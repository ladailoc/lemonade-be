import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error-handler';
import { setNoStoreHeaders } from '../../middleware/auth-tokens';
import { requireAuth } from '../../middleware/jwt-auth';
import { validateQuery } from '../../middleware/validate';
import { getDbNow } from '../payments/payment-expiration.service';

export const notificationsRouter = Router();

const ListNotificationsQuerySchema = z.object({
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(20),
});

notificationsRouter.use(setNoStoreHeaders);
notificationsRouter.use(requireAuth);

notificationsRouter.get('/', validateQuery(ListNotificationsQuerySchema), async (req, res) => {
  const userId = req.user!.id;
  const { unreadOnly, page, pageSize } = res.locals.validatedQuery as z.infer<
    typeof ListNotificationsQuerySchema
  >;

  const where = {
    userId,
    ...(unreadOnly ? { isRead: false } : {}),
  };

  const [total, unreadCount, items] = await Promise.all([
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId, isRead: false } }),
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  res.status(200).json({
    items: items.map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      message: n.message,
      referenceType: n.referenceType,
      referenceId: n.referenceId,
      actionUrl: n.actionUrl,
      isRead: n.isRead,
      readAt: n.readAt ? n.readAt.toISOString() : null,
      createdAt: n.createdAt.toISOString(),
    })),
    unreadCount,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  });
});

notificationsRouter.get('/unread-count', async (req, res) => {
  const userId = req.user!.id;
  const unreadCount = await prisma.notification.count({
    where: { userId, isRead: false },
  });
  res.status(200).json({ unreadCount });
});

notificationsRouter.patch('/:id/read', async (req, res) => {
  const userId = req.user!.id;
  const id = req.params.id ?? '';
  if (!/^[0-9a-fA-F-]{36}$/.test(id)) {
    throw new AppError(400, 'INVALID_ID', 'ID thông báo không hợp lệ.');
  }

  const existing = await prisma.notification.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Không tìm thấy thông báo.');
  }
  if (existing.userId !== userId) {
    throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập thông báo này.');
  }

  const dbNow = await getDbNow(prisma);
  const updated = existing.isRead
    ? existing
    : await prisma.notification.update({
        where: { id },
        data: { isRead: true, readAt: dbNow },
      });

  const unreadCount = await prisma.notification.count({
    where: { userId, isRead: false },
  });

  res.status(200).json({
    notification: {
      id: updated.id,
      isRead: updated.isRead,
      readAt: updated.readAt ? updated.readAt.toISOString() : null,
    },
    unreadCount,
  });
});

notificationsRouter.patch('/read-all', async (req, res) => {
  const userId = req.user!.id;
  const dbNow = await getDbNow(prisma);

  const result = await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true, readAt: dbNow },
  });

  res.status(200).json({
    updatedCount: result.count,
    unreadCount: 0,
  });
});
