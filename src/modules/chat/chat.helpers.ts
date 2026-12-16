import type { ChatParticipantRole, ChatSenderType, Prisma, PrismaClient } from '@prisma/client';
import type { Request } from 'express';
import { sha256Hex, timingSafeEqualSecret } from '../../lib/crypto';
import { AppError } from '../../middleware/error-handler';

export function extractChatTokenHeader(req: Request): string | null {
  const raw = req.header('X-Chat-Token');
  if (!raw || raw.trim().length < 16) return null;
  return raw.trim();
}

export function parseAfterCursor(rawCursor: string | undefined): {
  createdAt: Date;
  id: string;
} | null {
  if (!rawCursor) return null;
  const idx = rawCursor.indexOf('_');
  if (idx <= 0) return null;
  const isoPart = rawCursor.slice(0, idx);
  const idPart = rawCursor.slice(idx + 1);
  const d = new Date(isoPart);
  if (Number.isNaN(d.getTime()) || !/^[0-9a-fA-F-]{36}$/.test(idPart)) {
    return null;
  }
  return { createdAt: d, id: idPart };
}

export function formatMessageCursor(msg: { createdAt: Date; id: string }): string {
  return `${msg.createdAt.toISOString()}_${msg.id}`;
}

export async function assertConversationAccess(
  tx: Prisma.TransactionClient | PrismaClient,
  params: {
    conversationId: string;
    userId?: string | null;
    chatToken?: string | null;
    dbNow: Date;
  },
) {
  if (!/^[0-9a-fA-F-]{36}$/.test(params.conversationId)) {
    throw new AppError(400, 'INVALID_ID', 'ID hội thoại không hợp lệ.');
  }

  const conversation = await tx.conversation.findUnique({
    where: { id: params.conversationId },
  });
  if (!conversation) {
    throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Không tìm thấy hội thoại.');
  }

  const isUserOwner = Boolean(
    params.userId && conversation.userId && conversation.userId === params.userId,
  );
  const hasValidGuestToken = Boolean(
    params.chatToken &&
      conversation.guestTokenHash &&
      timingSafeEqualSecret(sha256Hex(params.chatToken), conversation.guestTokenHash) &&
      (!conversation.guestTokenExpiresAt ||
        params.dbNow <= new Date(conversation.guestTokenExpiresAt)),
  );

  if (!isUserOwner && !hasValidGuestToken) {
    if (params.chatToken) {
      throw new AppError(
        403,
        'INVALID_OR_EXPIRED_CHAT_TOKEN',
        'Phiên trò chuyện khách vãng lai đã hết hạn hoặc không hợp lệ. Vui lòng bắt đầu hội thoại mới.',
      );
    }
    throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập hội thoại này.');
  }

  return { conversation, isUserOwner, hasValidGuestToken };
}

export async function countUnreadForRole(
  tx: Prisma.TransactionClient | PrismaClient,
  conversationId: string,
  role: ChatParticipantRole,
): Promise<number> {
  const readState = await tx.conversationReadState.findUnique({
    where: { conversationId_participantRole: { conversationId, participantRole: role } },
  });

  const targetSenders: ChatSenderType[] =
    role === 'CUSTOMER_SIDE' ? ['ADMIN', 'BOT', 'SYSTEM'] : ['CUSTOMER', 'GUEST'];

  if (!readState) {
    return tx.message.count({
      where: { conversationId, senderType: { in: targetSenders } },
    });
  }

  return tx.message.count({
    where: {
      conversationId,
      senderType: { in: targetSenders },
      ...(readState.lastReadMessageId ? { id: { not: readState.lastReadMessageId } } : {}),
      createdAt: { gte: readState.lastReadAt },
    },
  });
}

export function serializeMessage(m: {
  id: string;
  conversationId: string;
  senderType: ChatSenderType;
  content: string;
  clientMessageId: string;
  createdAt: Date;
}) {
  return {
    id: m.id,
    conversationId: m.conversationId,
    senderType: m.senderType,
    content: m.content,
    clientMessageId: m.clientMessageId,
    createdAt: m.createdAt.toISOString(),
  };
}
