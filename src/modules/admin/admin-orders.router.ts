import type { OrderPaymentStatus, OrderStatus, Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { withPgTransactionRetry } from '../../lib/pg-retry';
import { AppError } from '../../middleware/error-handler';
import { validateBody, validateQuery } from '../../middleware/validate';
import { releaseOrderCouponsOnce } from '../orders/coupon.helper';
import { releaseOrderReservationsOnce } from '../orders/inventory.service';
import { createNotificationOnce, recordOrderStatusHistory } from '../orders/order-history.helper';
import {
  advanceOrderStatus,
  type FulfillmentTargetStatus,
} from '../orders/order-status.service';
import { getDbNow, lazyExpireOrderAttempts } from '../payments/payment-expiration.service';
import { recordAdminAuditLog } from './audit.helper';

export const adminOrdersRouter = Router();

const ListAdminOrdersQuerySchema = z.object({
  status: z
    .enum([
      'PENDING_PAYMENT',
      'PLACED',
      'CONFIRMED',
      'PROCESSING',
      'SHIPPING',
      'COMPLETED',
      'CANCELLED',
    ])
    .optional(),
  paymentStatus: z.enum(['UNPAID', 'PENDING', 'PAID', 'FAILED', 'EXPIRED']).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(20),
});

const AdvanceOrderBodySchema = z
  .object({
    targetStatus: z.enum(['CONFIRMED', 'PROCESSING', 'SHIPPING', 'COMPLETED']),
    codCollected: z.boolean().optional(),
  })
  .strict();

const AdminCancelOrderBodySchema = z
  .object({
    reason: z.string().trim().min(3, 'Vui lòng nhập lý do hủy đơn.').max(255),
  })
  .strict();

adminOrdersRouter.get('/', validateQuery(ListAdminOrdersQuerySchema), async (_req, res) => {
  const { status, paymentStatus, q, page, pageSize } = res.locals.validatedQuery as z.infer<
    typeof ListAdminOrdersQuerySchema
  >;

  const where: Prisma.OrderWhereInput = {
    ...(status ? { orderStatus: status } : {}),
    ...(paymentStatus ? { paymentStatus } : {}),
    ...(q
      ? {
          OR: [
            { orderCode: { contains: q, mode: 'insensitive' } },
            { customerPhoneNormalized: { contains: q } },
            { customerName: { contains: q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [total, items] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        orderCode: true,
        userId: true,
        customerName: true,
        customerPhoneNormalized: true,
        paymentMethod: true,
        orderStatus: true,
        paymentStatus: true,
        subtotal: true,
        discountAmount: true,
        shippingFee: true,
        totalAmount: true,
        couponCodeSnapshot: true,
        createdAt: true,
        _count: { select: { items: true } },
      },
    }),
  ]);

  res.status(200).json({
    items: items.map((o) => ({
      id: o.id,
      orderCode: o.orderCode,
      userId: o.userId,
      customerName: o.customerName,
      customerPhone: o.customerPhoneNormalized,
      paymentMethod: o.paymentMethod,
      orderStatus: o.orderStatus,
      paymentStatus: o.paymentStatus,
      subtotal: o.subtotal,
      discountAmount: o.discountAmount,
      shippingFee: o.shippingFee,
      totalAmount: o.totalAmount,
      couponCodeSnapshot: o.couponCodeSnapshot,
      itemCount: o._count.items,
      createdAt: o.createdAt.toISOString(),
    })),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  });
});

adminOrdersRouter.get('/:orderCode', async (req, res) => {
  const orderCode = (req.params.orderCode ?? '').trim().toUpperCase();
  const order = await prisma.order.findUnique({
    where: { orderCode },
    include: {
      items: { orderBy: { id: 'asc' } },
      statusHistory: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      paymentAttempts: { orderBy: { attemptNumber: 'desc' } },
    },
  });

  if (!order) {
    throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
  }

  res.status(200).json({
    order: {
      id: order.id,
      orderCode: order.orderCode,
      userId: order.userId,
      customerName: order.customerName,
      customerPhone: order.customerPhoneNormalized,
      customerEmail: order.customerEmail,
      province: order.province,
      addressDetail: order.addressDetail,
      note: order.note,
      paymentMethod: order.paymentMethod,
      orderStatus: order.orderStatus,
      paymentStatus: order.paymentStatus,
      subtotal: order.subtotal,
      discountAmount: order.discountAmount,
      productDiscountAmount: order.productDiscountAmount,
      shippingDiscountAmount: order.shippingDiscountAmount,
      shippingFee: order.shippingFee,
      totalAmount: order.totalAmount,
      couponCodeSnapshot: order.couponCodeSnapshot,
      createdAt: order.createdAt.toISOString(),
    },
    orderItems: order.items,
    statusHistory: order.statusHistory.map((h) => ({
      ...h,
      createdAt: h.createdAt.toISOString(),
    })),
    paymentAttempts: order.paymentAttempts.map((a) => ({
      id: a.id,
      paymentCode: a.paymentCode,
      attemptNumber: a.attemptNumber,
      status: a.status,
      amount: a.amount,
      isSandbox: a.isSandbox,
      transactionId: a.transactionId,
      failureReason: a.failureReason,
      expiresAt: a.expiresAt.toISOString(),
      verifiedAt: a.verifiedAt ? a.verifiedAt.toISOString() : null,
      createdAt: a.createdAt.toISOString(),
    })),
  });
});

adminOrdersRouter.post(
  '/:orderCode/advance',
  validateBody(AdvanceOrderBodySchema),
  async (req, res) => {
    const orderCode = (req.params.orderCode ?? '').trim().toUpperCase();
    const { targetStatus, codCollected } = req.body as z.infer<typeof AdvanceOrderBodySchema>;
    const adminUserId = req.user!.id;

    const updated = await advanceOrderStatus(prisma, {
      orderCode,
      targetStatus: targetStatus as FulfillmentTargetStatus,
      codCollected,
      adminUserId,
    });

    await prisma.adminAuditLog.create({
      data: {
        adminUserId,
        action: 'ORDER_ADVANCE',
        entityType: 'ORDER',
        entityId: orderCode,
        changeSummary: {
          targetStatus,
          codCollected: Boolean(codCollected),
          paymentStatus: updated.paymentStatus,
        },
      },
    });

    res.status(200).json({ order: updated });
  },
);

adminOrdersRouter.post(
  '/:orderCode/cancel',
  validateBody(AdminCancelOrderBodySchema),
  async (req, res) => {
    const orderCode = (req.params.orderCode ?? '').trim().toUpperCase();
    const { reason } = req.body as z.infer<typeof AdminCancelOrderBodySchema>;
    const adminUserId = req.user!.id;

    const result = await withPgTransactionRetry(prisma, async (tx) => {
      const dbNow = await getDbNow(tx);

      const lockedRows = await tx.$queryRaw<
        Array<{
          id: string;
          order_code: string;
          user_id: string | null;
          order_status: OrderStatus;
          payment_status: OrderPaymentStatus;
        }>
      >`
        SELECT id, order_code, user_id, order_status, payment_status
        FROM orders
        WHERE order_code = ${orderCode}
        FOR UPDATE
      `;

      const locked = lockedRows[0];
      if (!locked) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
      }

      await lazyExpireOrderAttempts(tx, locked.id, dbNow);

      const current = await tx.order.findUniqueOrThrow({ where: { id: locked.id } });
      if (current.orderStatus === 'CANCELLED') {
        throw new AppError(409, 'ALREADY_CANCELLED', 'Đơn hàng đã được hủy trước đó.');
      }
      if (current.paymentStatus === 'PAID') {
        throw new AppError(
          409,
          'PAID_ORDER_MANUAL_REFUND',
          'Đơn hàng đã thanh toán PAID không thể hủy tự động trên hệ thống.',
        );
      }
      if (current.orderStatus === 'SHIPPING' || current.orderStatus === 'COMPLETED') {
        throw new AppError(
          409,
          'CANCEL_NOT_ALLOWED',
          'Đơn hàng đang giao hoặc đã hoàn thành không thể hủy.',
        );
      }

      await tx.paymentAttempt.updateMany({
        where: { orderId: current.id, status: 'PENDING' },
        data: {
          status: 'CANCELLED',
          failureReason: `ADMIN_CANCELLED: ${reason}`,
          updatedAt: dbNow,
        },
      });

      const releasedReservationsCount = await releaseOrderReservationsOnce(
        tx,
        current.id,
        'RELEASED',
        ['HELD', 'COMMITTED'],
        dbNow,
      );

      await releaseOrderCouponsOnce(tx, current.id, ['RESERVED', 'REDEEMED'], dbNow);

      const updatedOrder = await tx.order.update({
        where: { id: current.id },
        data: { orderStatus: 'CANCELLED', updatedAt: dbNow },
        select: {
          id: true,
          orderCode: true,
          orderStatus: true,
          paymentStatus: true,
          updatedAt: true,
        },
      });

      await recordOrderStatusHistory(tx, {
        orderId: current.id,
        previousStatus: current.orderStatus,
        newStatus: 'CANCELLED',
        actorType: 'ADMIN',
        actorUserId: adminUserId,
        eventKey: 'order_cancelled_admin',
        note: reason,
        createdAt: dbNow,
      });

      if (current.userId) {
        await createNotificationOnce(tx, {
          userId: current.userId,
          type: 'ORDER',
          title: `Đơn hàng ${current.orderCode} đã được hủy`,
          message: `Quản trị viên đã hủy đơn ${current.orderCode}. Lý do: ${reason}`,
          referenceType: 'ORDER',
          referenceId: current.orderCode,
          actionUrl: `/account/orders/${current.orderCode}`,
          eventKey: `order_cancelled_admin_${current.id}`,
          createdAt: dbNow,
        });
      }

      await recordAdminAuditLog(tx, {
        adminUserId,
        action: 'ORDER_CANCEL',
        entityType: 'ORDER',
        entityId: current.orderCode,
        changeSummary: {
          previousStatus: current.orderStatus,
          reason,
          releasedReservationsCount,
        },
        createdAt: dbNow,
      });

      return { order: updatedOrder, releasedReservationsCount };
    });

    res.status(200).json(result);
  },
);
