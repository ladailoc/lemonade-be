import crypto from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { withPgTransactionRetry } from '../../lib/pg-retry';
import { AppError } from '../../middleware/error-handler';
import { validateBody, validateQuery } from '../../middleware/validate';
import {
  countUnreadForRole,
  formatMessageCursor,
  parseAfterCursor,
  serializeMessage,
} from '../chat/chat.helpers';
import { createNotificationOnce } from '../orders/order-history.helper';
import { getDbNow } from '../payments/payment-expiration.service';
import { recordAdminAuditLog } from './audit.helper';

export const adminChatRouter = Router();

const AdminListConversationsQuery = z.object({
  status: z.enum(['WAITING_SUPPORT', 'OPEN', 'RESOLVED', 'CLOSED']).optional(),
  q: z.string().trim().max(100).optional(),
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(20),
});

const AdminReplyBodySchema = z
  .object({
    content: z.string().trim().min(1).max(1000),
    clientMessageId: z.string().uuid(),
  })
  .strict();

const AdminStatusSchema = z
  .object({
    status: z.enum(['OPEN', 'RESOLVED', 'CLOSED']),
  })
  .strict();

const QuickReplyBodySchema = z
  .object({
    title: z.string().trim().min(2).max(100),
    content: z.string().trim().min(2).max(1000),
    isActive: z.boolean().default(true),
    sortOrder: z.number().int().min(0).default(0),
  })
  .strict();

const FaqPatchSchema = z
  .object({
    question: z.string().trim().min(2).max(200).optional(),
    answer: z.string().trim().min(2).max(2000).optional(),
    suggestedRoute: z.string().trim().max(120).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

adminChatRouter.get(
  '/conversations',
  validateQuery(AdminListConversationsQuery),
  async (_req, res) => {
    const { status, q, unreadOnly, page, pageSize } = res.locals.validatedQuery as z.infer<
      typeof AdminListConversationsQuery
    >;

    const where: Prisma.ConversationWhereInput = {
      ...(status ? { status } : {}),
      ...(q
        ? {
            OR: [
              { conversationCode: { contains: q, mode: 'insensitive' } },
              { subject: { contains: q, mode: 'insensitive' } },
              { guestDisplayName: { contains: q, mode: 'insensitive' } },
              { user: { email: { contains: q, mode: 'insensitive' } } },
              { user: { fullName: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const rows = await prisma.conversation.findMany({
      where,
      orderBy: { lastMessageAt: 'desc' },
      include: {
        user: { select: { id: true, email: true, fullName: true } },
        messages: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 },
      },
    });

    const mapped = await Promise.all(
      rows.map(async (c) => {
        const unreadAdminCount = await countUnreadForRole(prisma, c.id, 'ADMIN_SIDE');
        return {
          id: c.id,
          conversationCode: c.conversationCode,
          status: c.status,
          subject: c.subject,
          customerName: c.user?.fullName ?? c.guestDisplayName ?? 'Khách ghé thăm',
          customerEmail: c.user?.email ?? null,
          isGuest: !c.userId,
          userId: c.userId,
          unreadAdminCount,
          lastMessagePreview: c.messages[0]?.content ?? '',
          lastMessageAt: c.lastMessageAt.toISOString(),
        };
      }),
    );

    const filtered = unreadOnly ? mapped.filter((m) => m.unreadAdminCount > 0) : mapped;
    const total = filtered.length;
    const start = (page - 1) * pageSize;

    res.status(200).json({
      items: filtered.slice(start, start + pageSize),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  },
);

adminChatRouter.get('/conversations/:id/messages', async (req, res) => {
  const id = req.params.id ?? '';
  const afterCursorRaw = typeof req.query.afterCursor === 'string' ? req.query.afterCursor : undefined;
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 30));

  const conv = await prisma.conversation.findUnique({
    where: { id },
    include: { user: { select: { id: true, email: true, fullName: true } } },
  });
  if (!conv) {
    throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Không tìm thấy hội thoại.');
  }

  const parsedCursor = parseAfterCursor(afterCursorRaw);
  const [messages, customerOrders] = await Promise.all([
    prisma.message.findMany({
      where: {
        conversationId: id,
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
    }),
    conv.userId
      ? prisma.order.findMany({
          where: { userId: conv.userId },
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: {
            orderCode: true,
            orderStatus: true,
            paymentStatus: true,
            totalAmount: true,
            createdAt: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const lastReturned = messages[messages.length - 1];
  res.status(200).json({
    conversation: {
      id: conv.id,
      conversationCode: conv.conversationCode,
      status: conv.status,
      subject: conv.subject,
      customerName: conv.user?.fullName ?? conv.guestDisplayName ?? 'Khách ghé thăm',
      customerEmail: conv.user?.email ?? null,
      userId: conv.userId,
    },
    customerOrders: customerOrders.map((o) => ({
      ...o,
      createdAt: o.createdAt.toISOString(),
    })),
    messages: messages.map(serializeMessage),
    nextCursor: lastReturned ? formatMessageCursor(lastReturned) : afterCursorRaw ?? null,
  });
});

adminChatRouter.post(
  '/conversations/:id/reply',
  validateBody(AdminReplyBodySchema),
  async (req, res) => {
    const id = req.params.id ?? '';
    const body = req.body as z.infer<typeof AdminReplyBodySchema>;
    const adminUserId = req.user!.id;

    const outcome = await withPgTransactionRetry(prisma, async (tx) => {
      const dbNow = await getDbNow(tx);
      const conv = await tx.conversation.findUnique({ where: { id } });
      if (!conv) {
        throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Không tìm thấy hội thoại.');
      }
      if (conv.status === 'CLOSED') {
        throw new AppError(409, 'CONVERSATION_CLOSED', 'Vui lòng mở lại hội thoại trước khi trả lời.');
      }

      const replay = await tx.message.findUnique({
        where: {
          conversationId_clientMessageId: {
            conversationId: id,
            clientMessageId: body.clientMessageId,
          },
        },
      });
      if (replay) {
        return { statusCode: 200 as const, message: serializeMessage(replay), conversation: conv };
      }

      const msg = await tx.message.create({
        data: {
          conversationId: id,
          senderType: 'ADMIN',
          senderUserId: adminUserId,
          content: body.content,
          clientMessageId: body.clientMessageId,
          createdAt: dbNow,
        },
      });

      const updatedConv = await tx.conversation.update({
        where: { id },
        data: {
          status: 'OPEN',
          assignedAdminId: conv.assignedAdminId ?? adminUserId,
          lastMessageAt: dbNow,
        },
      });

      await tx.conversationReadState.upsert({
        where: {
          conversationId_participantRole: { conversationId: id, participantRole: 'ADMIN_SIDE' },
        },
        update: { lastReadMessageId: msg.id, lastReadAt: dbNow },
        create: {
          conversationId: id,
          participantRole: 'ADMIN_SIDE',
          lastReadMessageId: msg.id,
          lastReadAt: dbNow,
        },
      });

      if (conv.userId) {
        await createNotificationOnce(tx, {
          userId: conv.userId,
          type: 'CHAT',
          title: `Phản hồi mới từ LEMONADE. Care (${conv.conversationCode})`,
          message: body.content.slice(0, 120),
          referenceType: 'CONVERSATION',
          referenceId: conv.id,
          actionUrl: '/products',
          eventKey: `chat_reply_${msg.id}`,
          createdAt: dbNow,
        });
      }

      return { statusCode: 201 as const, message: serializeMessage(msg), conversation: updatedConv };
    });

    res.status(outcome.statusCode).json({
      message: outcome.message,
      conversation: {
        id: outcome.conversation.id,
        status: outcome.conversation.status,
      },
    });
  },
);

adminChatRouter.patch(
  '/conversations/:id/status',
  validateBody(AdminStatusSchema),
  async (req, res) => {
    const id = req.params.id ?? '';
    const { status } = req.body as z.infer<typeof AdminStatusSchema>;
    const adminUserId = req.user!.id;

    const updated = await withPgTransactionRetry(prisma, async (tx) => {
      const dbNow = await getDbNow(tx);
      const conv = await tx.conversation.findUnique({ where: { id } });
      if (!conv) {
        throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Không tìm thấy hội thoại.');
      }

      await tx.message.create({
        data: {
          conversationId: id,
          senderType: 'SYSTEM',
          senderUserId: adminUserId,
          content:
            status === 'RESOLVED'
              ? 'Nhân viên hỗ trợ đã đánh dấu hội thoại đã xử lý.'
              : status === 'CLOSED'
                ? 'Hội thoại đã được đóng.'
                : 'Hội thoại đã được mở lại để tiếp tục hỗ trợ.',
          clientMessageId: crypto.randomUUID(),
          createdAt: dbNow,
        },
      });

      const row = await tx.conversation.update({
        where: { id },
        data: {
          status,
          closedAt: status === 'CLOSED' ? dbNow : null,
          lastMessageAt: dbNow,
        },
      });

      await recordAdminAuditLog(tx, {
        adminUserId,
        action: 'CHAT_STATUS_UPDATE',
        entityType: 'CONVERSATION',
        entityId: id,
        changeSummary: { previousStatus: conv.status, nextStatus: status },
        createdAt: dbNow,
      });

      return row;
    });

    res.status(200).json({
      conversation: {
        id: updated.id,
        status: updated.status,
        closedAt: updated.closedAt ? updated.closedAt.toISOString() : null,
      },
    });
  },
);

adminChatRouter.patch('/conversations/:id/read', async (req, res) => {
  const id = req.params.id ?? '';
  const dbNow = await getDbNow(prisma);

  await prisma.conversationReadState.upsert({
    where: {
      conversationId_participantRole: { conversationId: id, participantRole: 'ADMIN_SIDE' },
    },
    update: { lastReadAt: dbNow },
    create: {
      conversationId: id,
      participantRole: 'ADMIN_SIDE',
      lastReadAt: dbNow,
    },
  });

  res.status(200).json({ unreadAdminCount: 0 });
});

adminChatRouter.get('/quick-replies', async (_req, res) => {
  const items = await prisma.quickReply.findMany({
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  res.status(200).json({ items });
});

adminChatRouter.post('/quick-replies', validateBody(QuickReplyBodySchema), async (req, res) => {
  const body = req.body as z.infer<typeof QuickReplyBodySchema>;
  const adminUserId = req.user!.id;

  const item = await withPgTransactionRetry(prisma, async (tx) => {
    const qr = await tx.quickReply.create({ data: body });
    await recordAdminAuditLog(tx, {
      adminUserId,
      action: 'QUICK_REPLY_CREATE',
      entityType: 'QUICK_REPLY',
      entityId: qr.id,
      changeSummary: { title: qr.title },
    });
    return qr;
  });
  res.status(201).json({ item });
});

adminChatRouter.delete('/quick-replies/:id', async (req, res) => {
  const id = req.params.id ?? '';
  const adminUserId = req.user!.id;

  await withPgTransactionRetry(prisma, async (tx) => {
    await tx.quickReply.delete({ where: { id } });
    await recordAdminAuditLog(tx, {
      adminUserId,
      action: 'QUICK_REPLY_DELETE',
      entityType: 'QUICK_REPLY',
      entityId: id,
      changeSummary: { deleted: true },
    });
  });
  res.status(200).json({ deleted: true });
});

adminChatRouter.get('/faqs', async (_req, res) => {
  const items = await prisma.fAQItem.findMany({ orderBy: { sortOrder: 'asc' } });
  res.status(200).json({ items });
});

adminChatRouter.patch('/faqs/:id', validateBody(FaqPatchSchema), async (req, res) => {
  const id = req.params.id ?? '';
  const body = req.body as z.infer<typeof FaqPatchSchema>;
  const adminUserId = req.user!.id;

  const item = await withPgTransactionRetry(prisma, async (tx) => {
    const faq = await tx.fAQItem.update({ where: { id }, data: body });
    await recordAdminAuditLog(tx, {
      adminUserId,
      action: 'FAQ_UPDATE',
      entityType: 'FAQ_ITEM',
      entityId: id,
      changeSummary: { topicKey: faq.topicKey },
    });
    return faq;
  });
  res.status(200).json({ item });
});
