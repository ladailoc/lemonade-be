import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import {
  generateConversationCode,
  generateOrderAccessToken,
  sha256Hex,
  timingSafeEqualSecret,
} from '../../lib/crypto';
import { withPgTransactionRetry } from '../../lib/pg-retry';
import { rejectTokenInQuery, setNoStoreHeaders } from '../../middleware/auth-tokens';
import { AppError } from '../../middleware/error-handler';
import { optionalAuth, requireAuth } from '../../middleware/jwt-auth';
import { chatConversationLimiter, chatMessageLimiter } from '../../middleware/rate-limit';
import { validateBody, validateQuery } from '../../middleware/validate';
import { getDbNow } from '../payments/payment-expiration.service';
import {
  assertConversationAccess,
  countUnreadForRole,
  extractChatTokenHeader,
  formatMessageCursor,
  parseAfterCursor,
  serializeMessage,
} from './chat.helpers';

export const chatRouter = Router();

const CreateConversationSchema = z
  .object({
    subject: z.string().trim().min(2, 'Tiêu đề tối thiểu 2 ký tự.').max(160),
    initialMessage: z
      .string()
      .trim()
      .min(1, 'Tin nhắn không được để trống.')
      .max(1000, 'Tin nhắn tối đa 1000 ký tự.'),
    clientMessageId: z.string().uuid('clientMessageId phải là UUID v4 hợp lệ.'),
    guestDisplayName: z.string().trim().max(80).optional(),
  })
  .strict();

const SendMessageSchema = z
  .object({
    content: z
      .string()
      .trim()
      .min(1, 'Tin nhắn không được để trống.')
      .max(1000, 'Tin nhắn tối đa 1000 ký tự.'),
    clientMessageId: z.string().uuid('clientMessageId phải là UUID v4 hợp lệ.'),
  })
  .strict();

const MessagesQuerySchema = z.object({
  afterCursor: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
});

const MarkReadSchema = z
  .object({
    lastReadMessageId: z.string().uuid().optional(),
  })
  .strict()
  .optional();

chatRouter.use(setNoStoreHeaders);

// Public scripted FAQ topics (does NOT create empty DB conversation TC132)
chatRouter.get('/faqs', async (_req, res) => {
  const items = await prisma.fAQItem.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: 'asc' },
    select: {
      id: true,
      topicKey: true,
      question: true,
      answer: true,
      suggestedRoute: true,
      sortOrder: true,
    },
  });
  res.status(200).json({ items });
});

chatRouter.use('/conversations', rejectTokenInQuery);

chatRouter.post(
  '/conversations',
  optionalAuth,
  chatConversationLimiter,
  validateBody(CreateConversationSchema),
  async (req, res) => {
    const body = req.body as z.infer<typeof CreateConversationSchema>;
    const userId = req.user?.id ?? null;

    const result = await withPgTransactionRetry(prisma, async (tx) => {
      const dbNow = await getDbNow(tx);
      const guestTokenPair = !userId ? generateOrderAccessToken() : null;
      const guestExpiresAt = !userId
        ? new Date(dbNow.getTime() + 7 * 24 * 60 * 60 * 1000)
        : null;

      const conversation = await tx.conversation.create({
        data: {
          conversationCode: generateConversationCode(dbNow),
          userId,
          guestTokenHash: guestTokenPair ? guestTokenPair.tokenHash : null,
          guestTokenExpiresAt: guestExpiresAt,
          guestDisplayName: !userId ? (body.guestDisplayName?.trim() || 'Khách ghé thăm') : null,
          status: 'WAITING_SUPPORT',
          subject: body.subject,
          lastMessageAt: dbNow,
          createdAt: dbNow,
        },
      });

      const senderType = userId ? 'CUSTOMER' : 'GUEST';
      const firstMsg = await tx.message.create({
        data: {
          conversationId: conversation.id,
          senderType,
          senderUserId: userId,
          content: body.initialMessage,
          clientMessageId: body.clientMessageId,
          createdAt: dbNow,
        },
      });

      await tx.conversationReadState.createMany({
        data: [
          {
            conversationId: conversation.id,
            participantRole: 'CUSTOMER_SIDE',
            lastReadMessageId: firstMsg.id,
            lastReadAt: dbNow,
          },
          {
            conversationId: conversation.id,
            participantRole: 'ADMIN_SIDE',
            lastReadMessageId: null,
            lastReadAt: new Date(dbNow.getTime() - 1000),
          },
        ],
      });

      return {
        conversation: {
          id: conversation.id,
          conversationCode: conversation.conversationCode,
          status: conversation.status,
          subject: conversation.subject,
          lastMessageAt: conversation.lastMessageAt.toISOString(),
          createdAt: conversation.createdAt.toISOString(),
        },
        initialMessage: serializeMessage(firstMsg),
        ...(guestTokenPair ? { guestChatToken: guestTokenPair.rawToken } : {}),
      };
    });

    res.status(201).json(result);
  },
);

chatRouter.get('/conversations', requireAuth, async (req, res) => {
  const userId = req.user!.id;
  const rows = await prisma.conversation.findMany({
    where: { userId },
    orderBy: { lastMessageAt: 'desc' },
    take: 20,
    include: {
      messages: {
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
      },
    },
  });

  const items = await Promise.all(
    rows.map(async (c) => ({
      id: c.id,
      conversationCode: c.conversationCode,
      status: c.status,
      subject: c.subject,
      lastMessageAt: c.lastMessageAt.toISOString(),
      lastMessagePreview: c.messages[0]?.content ?? '',
      unreadCount: await countUnreadForRole(prisma, c.id, 'CUSTOMER_SIDE'),
    })),
  );

  res.status(200).json({ items });
});

chatRouter.get(
  '/conversations/:id/messages',
  optionalAuth,
  validateQuery(MessagesQuerySchema),
  async (req, res) => {
    const conversationId = req.params.id ?? '';
    const { afterCursor, limit } = res.locals.validatedQuery as z.infer<
      typeof MessagesQuerySchema
    >;
    const chatToken = extractChatTokenHeader(req);
    const dbNow = await getDbNow(prisma);

    const { conversation } = await assertConversationAccess(prisma, {
      conversationId,
      userId: req.user?.id,
      chatToken,
      dbNow,
    });

    const parsedCursor = parseAfterCursor(afterCursor);

    const messages = await prisma.message.findMany({
      where: {
        conversationId: conversation.id,
        ...(parsedCursor
          ? {
              OR: [
                { createdAt: { gt: parsedCursor.createdAt } },
                { createdAt: parsedCursor.createdAt, id: { gt: parsedCursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit,
    });

    const unreadCount = await countUnreadForRole(prisma, conversation.id, 'CUSTOMER_SIDE');
    const lastReturned = messages[messages.length - 1];

    res.status(200).json({
      conversation: {
        id: conversation.id,
        conversationCode: conversation.conversationCode,
        status: conversation.status,
        subject: conversation.subject,
        lastMessageAt: conversation.lastMessageAt.toISOString(),
        closedAt: conversation.closedAt ? conversation.closedAt.toISOString() : null,
      },
      messages: messages.map(serializeMessage),
      nextCursor: lastReturned ? formatMessageCursor(lastReturned) : afterCursor ?? null,
      unreadCount,
    });
  },
);

chatRouter.post(
  '/conversations/:id/messages',
  optionalAuth,
  chatMessageLimiter,
  validateBody(SendMessageSchema),
  async (req, res) => {
    const conversationId = req.params.id ?? '';
    const body = req.body as z.infer<typeof SendMessageSchema>;
    const chatToken = extractChatTokenHeader(req);
    const userId = req.user?.id ?? null;

    const outcome = await withPgTransactionRetry(prisma, async (tx) => {
      const dbNow = await getDbNow(tx);
      const { conversation, isUserOwner } = await assertConversationAccess(tx, {
        conversationId,
        userId,
        chatToken,
        dbNow,
      });

      const existingMsg = await tx.message.findUnique({
        where: {
          conversationId_clientMessageId: {
            conversationId: conversation.id,
            clientMessageId: body.clientMessageId,
          },
        },
      });
      if (existingMsg) {
        return {
          statusCode: 200 as const,
          message: serializeMessage(existingMsg),
          conversation,
        };
      }

      const nextStatus =
        conversation.status === 'RESOLVED'
          ? 'OPEN'
          : conversation.status === 'CLOSED'
            ? 'WAITING_SUPPORT'
            : conversation.status;

      const senderType = isUserOwner && userId ? 'CUSTOMER' : 'GUEST';

      let createdMsg;
      try {
        createdMsg = await tx.message.create({
          data: {
            conversationId: conversation.id,
            senderType,
            senderUserId: senderType === 'CUSTOMER' ? userId : null,
            content: body.content,
            clientMessageId: body.clientMessageId,
            createdAt: dbNow,
          },
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          const replay = await tx.message.findUniqueOrThrow({
            where: {
              conversationId_clientMessageId: {
                conversationId: conversation.id,
                clientMessageId: body.clientMessageId,
              },
            },
          });
          return { statusCode: 200 as const, message: serializeMessage(replay), conversation };
        }
        throw err;
      }

      const updatedConv = await tx.conversation.update({
        where: { id: conversation.id },
        data: {
          status: nextStatus,
          closedAt: null,
          lastMessageAt: dbNow,
        },
      });

      await tx.conversationReadState.upsert({
        where: {
          conversationId_participantRole: {
            conversationId: conversation.id,
            participantRole: 'CUSTOMER_SIDE',
          },
        },
        update: { lastReadMessageId: createdMsg.id, lastReadAt: dbNow },
        create: {
          conversationId: conversation.id,
          participantRole: 'CUSTOMER_SIDE',
          lastReadMessageId: createdMsg.id,
          lastReadAt: dbNow,
        },
      });

      return {
        statusCode: 201 as const,
        message: serializeMessage(createdMsg),
        conversation: updatedConv,
      };
    });

    res.status(outcome.statusCode).json({
      message: outcome.message,
      conversation: {
        id: outcome.conversation.id,
        status: outcome.conversation.status,
        lastMessageAt: outcome.conversation.lastMessageAt.toISOString(),
      },
    });
  },
);

chatRouter.patch(
  '/conversations/:id/read',
  optionalAuth,
  validateBody(MarkReadSchema),
  async (req, res) => {
    const conversationId = req.params.id ?? '';
    const body = (req.body as z.infer<typeof MarkReadSchema>) ?? {};
    const chatToken = extractChatTokenHeader(req);
    const dbNow = await getDbNow(prisma);

    const { conversation } = await assertConversationAccess(prisma, {
      conversationId,
      userId: req.user?.id,
      chatToken,
      dbNow,
    });

    await prisma.conversationReadState.upsert({
      where: {
        conversationId_participantRole: {
          conversationId: conversation.id,
          participantRole: 'CUSTOMER_SIDE',
        },
      },
      update: {
        ...(body?.lastReadMessageId ? { lastReadMessageId: body.lastReadMessageId } : {}),
        lastReadAt: dbNow,
      },
      create: {
        conversationId: conversation.id,
        participantRole: 'CUSTOMER_SIDE',
        lastReadMessageId: body?.lastReadMessageId ?? null,
        lastReadAt: dbNow,
      },
    });

    res.status(200).json({ unreadCount: 0 });
  },
);

chatRouter.post('/conversations/:id/close', optionalAuth, async (req, res) => {
  const conversationId = req.params.id ?? '';
  const chatToken = extractChatTokenHeader(req);

  const updated = await withPgTransactionRetry(prisma, async (tx) => {
    const dbNow = await getDbNow(tx);
    const { conversation } = await assertConversationAccess(tx, {
      conversationId,
      userId: req.user?.id,
      chatToken,
      dbNow,
    });

    if (conversation.status === 'CLOSED') {
      throw new AppError(409, 'ALREADY_CLOSED', 'Hội thoại này đã được đóng trước đó.');
    }

    await tx.message.create({
      data: {
        conversationId: conversation.id,
        senderType: 'SYSTEM',
        content: 'Khách hàng đã đóng hội thoại hỗ trợ.',
        clientMessageId: crypto.randomUUID(),
        createdAt: dbNow,
      },
    });

    return tx.conversation.update({
      where: { id: conversation.id },
      data: { status: 'CLOSED', closedAt: dbNow, lastMessageAt: dbNow },
    });
  });

  res.status(200).json({
    conversation: {
      id: updated.id,
      status: updated.status,
      closedAt: updated.closedAt ? updated.closedAt.toISOString() : null,
    },
  });
});

chatRouter.post('/conversations/:id/claim', requireAuth, async (req, res) => {
  const conversationId = req.params.id ?? '';
  const userId = req.user!.id;
  const chatToken = extractChatTokenHeader(req);
  if (!chatToken) {
    throw new AppError(401, 'CHAT_TOKEN_REQUIRED', 'Cần cung cấp X-Chat-Token hợp lệ để liên kết hội thoại.');
  }

  const updated = await withPgTransactionRetry(prisma, async (tx) => {
    const dbNow = await getDbNow(tx);
    const conv = await tx.conversation.findUnique({ where: { id: conversationId } });
    if (!conv) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Không tìm thấy hội thoại.');
    }
    if (conv.userId) {
      throw new AppError(409, 'ALREADY_CLAIMED', 'Hội thoại này đã thuộc về một tài khoản.');
    }
    if (
      !conv.guestTokenHash ||
      !timingSafeEqualSecret(sha256Hex(chatToken), conv.guestTokenHash) ||
      (conv.guestTokenExpiresAt && dbNow > new Date(conv.guestTokenExpiresAt))
    ) {
      throw new AppError(403, 'INVALID_OR_EXPIRED_CHAT_TOKEN', 'Không thể xác thực phiên trò chuyện khách.');
    }

    return tx.conversation.update({
      where: { id: conv.id },
      data: {
        userId,
        guestTokenHash: null,
        guestTokenExpiresAt: null,
      },
    });
  });

  res.status(200).json({
    conversation: {
      id: updated.id,
      conversationCode: updated.conversationCode,
      userId: updated.userId,
      status: updated.status,
    },
  });
});
