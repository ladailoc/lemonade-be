import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { withPgTransactionRetry } from '../../lib/pg-retry';
import { AppError } from '../../middleware/error-handler';
import { validateBody, validateQuery } from '../../middleware/validate';
import { getDbNow } from '../payments/payment-expiration.service';
import { recordAdminAuditLog } from './audit.helper';

export const adminOpsRouter = Router();

// --- MODULE #1: OVERVIEW ANALYTICS ---

const OverviewQuerySchema = z.object({
  range: z.enum(['7d', '30d']).default('7d'),
});

adminOpsRouter.get('/overview', validateQuery(OverviewQuerySchema), async (_req, res) => {
  const { range } = res.locals.validatedQuery as z.infer<typeof OverviewQuerySchema>;
  const days = range === '30d' ? 30 : 7;
  const dbNow = await getDbNow(prisma);
  const since = new Date(dbNow.getTime() - days * 24 * 60 * 60 * 1000);

  const [
    totalOrders,
    pendingOrders,
    activeProducts,
    activeCustomers,
    pendingContacts,
    openChats,
    recentOrders,
    sandboxAttemptsSum,
  ] = await Promise.all([
    prisma.order.count(),
    prisma.order.count({
      where: { orderStatus: { in: ['PENDING_PAYMENT', 'PLACED', 'CONFIRMED', 'PROCESSING'] } },
    }),
    prisma.product.count({ where: { isActive: true, category: { isActive: true } } }),
    prisma.user.count({ where: { role: 'CUSTOMER', isActive: true } }),
    prisma.contactMessage.count({ where: { status: 'NEW' } }),
    prisma.conversation.count({ where: { status: { in: ['WAITING_SUPPORT', 'OPEN'] } } }),
    prisma.order.findMany({
      where: { createdAt: { gte: since } },
      select: {
        paymentMethod: true,
        orderStatus: true,
        paymentStatus: true,
        totalAmount: true,
        createdAt: true,
      },
    }),
    prisma.paymentAttempt.aggregate({
      where: { isSandbox: true, status: 'SUCCEEDED', verifiedAt: { gte: since } },
      _sum: { amount: true },
      _count: { _all: true },
    }),
  ]);

  let confirmedCodOrCompletedRevenue = 0;
  let sandboxPaidOrderTotal = 0;
  const dailyMap = new Map<
    string,
    { date: string; confirmedRevenue: number; sandboxVolume: number; orderCount: number }
  >();

  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(dbNow.getTime() - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    dailyMap.set(key, { date: key, confirmedRevenue: 0, sandboxVolume: 0, orderCount: 0 });
  }

  for (const o of recentOrders) {
    const key = o.createdAt.toISOString().slice(0, 10);
    const bucket = dailyMap.get(key);
    if (bucket) bucket.orderCount += 1;

    if (o.paymentMethod === 'COD' && o.paymentStatus === 'PAID' && o.orderStatus === 'COMPLETED') {
      confirmedCodOrCompletedRevenue += o.totalAmount;
      if (bucket) bucket.confirmedRevenue += o.totalAmount;
    } else if (o.paymentMethod === 'BANK_TRANSFER' && o.paymentStatus === 'PAID') {
      sandboxPaidOrderTotal += o.totalAmount;
      if (bucket) bucket.sandboxVolume += o.totalAmount;
    }
  }

  res.status(200).json({
    range,
    kpis: {
      totalOrders,
      pendingOrders,
      activeProducts,
      activeCustomers,
      pendingContacts,
      openChats,
      confirmedCodRevenue: confirmedCodOrCompletedRevenue,
      sandboxSimulatedRevenue: sandboxPaidOrderTotal,
      sandboxSucceededAttempts: sandboxAttemptsSum._count._all,
    },
    dailySeries: Array.from(dailyMap.values()),
    revenueNote:
      'Số liệu COD đã thu tiền hoàn tất và giao dịch chuyển khoản thử nghiệm Sandbox được tách biệt hoàn toàn theo quy tắc quản trị dữ liệu.',
  });
});

// --- MODULE #6: REVIEWS MODERATION ---

adminOpsRouter.get('/reviews', async (_req, res) => {
  const reviews = await prisma.productReview.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: {
      user: { select: { email: true, fullName: true } },
      product: { select: { name: true, slug: true } },
    },
  });

  res.status(200).json({
    items: reviews.map((r) => ({
      id: r.id,
      rating: r.rating,
      title: r.title,
      comment: r.comment,
      isVerifiedPurchase: r.isVerifiedPurchase,
      isVisible: r.isVisible,
      authorName: r.user.fullName,
      authorEmail: r.user.email,
      productName: r.product.name,
      productSlug: r.product.slug,
      createdAt: r.createdAt.toISOString(),
    })),
  });
});

const ReviewModerationSchema = z
  .object({
    isVisible: z.boolean(),
  })
  .strict();

adminOpsRouter.patch(
  '/reviews/:id',
  validateBody(ReviewModerationSchema),
  async (req, res) => {
    const id = req.params.id ?? '';
    const { isVisible } = req.body as z.infer<typeof ReviewModerationSchema>;
    const adminUserId = req.user!.id;

    const updated = await withPgTransactionRetry(prisma, async (tx) => {
      const existing = await tx.productReview.findUnique({ where: { id } });
      if (!existing) {
        throw new AppError(404, 'REVIEW_NOT_FOUND', 'Không tìm thấy đánh giá.');
      }
      const row = await tx.productReview.update({
        where: { id },
        data: { isVisible },
      });
      await recordAdminAuditLog(tx, {
        adminUserId,
        action: 'REVIEW_MODERATION',
        entityType: 'PRODUCT_REVIEW',
        entityId: id,
        changeSummary: { isVisible },
      });
      return row;
    });

    res.status(200).json({ review: { id: updated.id, isVisible: updated.isVisible } });
  },
);

// --- MODULE #7: CUSTOMERS MANAGEMENT ---

adminOpsRouter.get('/customers', async (_req, res) => {
  const users = await prisma.user.findMany({
    orderBy: [{ role: 'asc' }, { createdAt: 'desc' }],
    select: {
      id: true,
      email: true,
      fullName: true,
      phoneNormalized: true,
      role: true,
      isActive: true,
      createdAt: true,
      _count: { select: { orders: true } },
    },
  });

  res.status(200).json({
    items: users.map((u) => ({
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      phone: u.phoneNormalized,
      role: u.role,
      isActive: u.isActive,
      orderCount: u._count.orders,
      createdAt: u.createdAt.toISOString(),
    })),
  });
});

adminOpsRouter.get('/customers/:id', async (req, res) => {
  const id = req.params.id ?? '';
  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      fullName: true,
      phoneNormalized: true,
      role: true,
      isActive: true,
      createdAt: true,
      orders: {
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: {
          orderCode: true,
          orderStatus: true,
          paymentStatus: true,
          totalAmount: true,
          createdAt: true,
        },
      },
    },
  });

  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng.');
  }

  res.status(200).json({
    customer: {
      ...user,
      phone: user.phoneNormalized,
      createdAt: user.createdAt.toISOString(),
      orders: user.orders.map((o) => ({ ...o, createdAt: o.createdAt.toISOString() })),
    },
  });
});

const CustomerToggleSchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();

adminOpsRouter.patch(
  '/customers/:id',
  validateBody(CustomerToggleSchema),
  async (req, res) => {
    const id = req.params.id ?? '';
    const { isActive } = req.body as z.infer<typeof CustomerToggleSchema>;
    const adminUserId = req.user!.id;

    if (id === adminUserId && !isActive) {
      throw new AppError(400, 'SELF_LOCK_FORBIDDEN', 'Không thể tự khóa tài khoản quản trị đang đăng nhập.');
    }

    const updated = await withPgTransactionRetry(prisma, async (tx) => {
      const target = await tx.user.findUnique({ where: { id } });
      if (!target) {
        throw new AppError(404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.');
      }

      if (target.role === 'ADMIN' && !isActive) {
        const activeAdmins = await tx.user.count({
          where: { role: 'ADMIN', isActive: true },
        });
        if (activeAdmins <= 1) {
          throw new AppError(400, 'LAST_ADMIN_LOCK_FORBIDDEN', 'Phải giữ ít nhất một tài khoản Quản trị đang hoạt động.');
        }
      }

      const row = await tx.user.update({
        where: { id },
        data: {
          isActive,
          ...(!isActive ? { tokenVersion: { increment: 1 } } : {}),
        },
        select: { id: true, email: true, isActive: true, tokenVersion: true },
      });

      await recordAdminAuditLog(tx, {
        adminUserId,
        action: 'CUSTOMER_STATUS_UPDATE',
        entityType: 'USER',
        entityId: id,
        changeSummary: { isActive, revokedSessions: !isActive },
      });

      return row;
    });

    res.status(200).json({ customer: updated });
  },
);

// --- MODULE #8: CONTACTS & AUDIT LOGS ---

adminOpsRouter.get('/contacts', async (_req, res) => {
  const messages = await prisma.contactMessage.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  res.status(200).json({
    items: messages.map((m) => ({
      id: m.id,
      fullName: m.fullName,
      contactInfo: m.contactInfo,
      subject: m.subject,
      message: m.message,
      status: m.status,
      readAt: m.readAt ? m.readAt.toISOString() : null,
      processedAt: m.processedAt ? m.processedAt.toISOString() : null,
      processedByAdminId: m.processedByAdminId,
      createdAt: m.createdAt.toISOString(),
    })),
  });
});

const ContactPatchSchema = z
  .object({
    status: z.enum(['READ', 'PROCESSED']),
  })
  .strict();

adminOpsRouter.patch(
  '/contacts/:id',
  validateBody(ContactPatchSchema),
  async (req, res) => {
    const id = req.params.id ?? '';
    const { status } = req.body as z.infer<typeof ContactPatchSchema>;
    const adminUserId = req.user!.id;

    const updated = await withPgTransactionRetry(prisma, async (tx) => {
      const dbNow = await getDbNow(tx);
      const existing = await tx.contactMessage.findUnique({ where: { id } });
      if (!existing) {
        throw new AppError(404, 'CONTACT_NOT_FOUND', 'Không tìm thấy tin nhắn liên hệ.');
      }

      const row = await tx.contactMessage.update({
        where: { id },
        data: {
          status,
          readAt: existing.readAt ?? dbNow,
          ...(status === 'PROCESSED'
            ? { processedAt: dbNow, processedByAdminId: adminUserId }
            : {}),
        },
      });

      await recordAdminAuditLog(tx, {
        adminUserId,
        action: 'CONTACT_STATUS_UPDATE',
        entityType: 'CONTACT_MESSAGE',
        entityId: id,
        changeSummary: { status },
        createdAt: dbNow,
      });

      return row;
    });

    res.status(200).json({
      contact: {
        id: updated.id,
        status: updated.status,
        readAt: updated.readAt ? updated.readAt.toISOString() : null,
        processedAt: updated.processedAt ? updated.processedAt.toISOString() : null,
      },
    });
  },
);

adminOpsRouter.get('/audit-logs', async (_req, res) => {
  const logs = await prisma.adminAuditLog.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: {
      adminUser: { select: { email: true, fullName: true } },
    },
  });

  res.status(200).json({
    items: logs.map((l) => ({
      id: l.id,
      action: l.action,
      entityType: l.entityType,
      entityId: l.entityId,
      changeSummary: l.changeSummary,
      adminEmail: l.adminUser.email,
      adminName: l.adminUser.fullName,
      createdAt: l.createdAt.toISOString(),
    })),
  });
});
