import type { OrderPaymentStatus, OrderStatus, PaymentMethod, PrismaClient } from '@prisma/client';
import { timingSafeEqualSecret } from '../../lib/crypto';
import { withPgTransactionRetry } from '../../lib/pg-retry';
import { AppError } from '../../middleware/error-handler';
import { getDbNow, lazyExpireOrderAttempts } from '../payments/payment-expiration.service';
import { releaseOrderCouponsOnce } from './coupon.helper';
import { releaseOrderReservationsOnce } from './inventory.service';
import { createNotificationOnce, recordOrderStatusHistory } from './order-history.helper';

export type FulfillmentTargetStatus = 'CONFIRMED' | 'PROCESSING' | 'SHIPPING' | 'COMPLETED';

const FULFILLMENT_PREDECESSOR: Record<FulfillmentTargetStatus, OrderStatus> = {
  CONFIRMED: 'PLACED',
  PROCESSING: 'CONFIRMED',
  SHIPPING: 'PROCESSING',
  COMPLETED: 'SHIPPING',
};

const STATUS_LABELS_VI: Record<FulfillmentTargetStatus, string> = {
  CONFIRMED: 'đã được xác nhận',
  PROCESSING: 'đang được chuẩn bị',
  SHIPPING: 'đang được giao đến bạn',
  COMPLETED: 'đã giao thành công',
};

export function assertCanTransitionFulfillment(params: {
  currentOrderStatus: OrderStatus;
  targetOrderStatus: FulfillmentTargetStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: OrderPaymentStatus;
  codCollected?: boolean;
}): void {
  const expectedPrev = FULFILLMENT_PREDECESSOR[params.targetOrderStatus];
  if (params.currentOrderStatus !== expectedPrev) {
    throw new AppError(
      409,
      'INVALID_TRANSITION',
      `Không thể chuyển trạng thái đơn hàng từ ${params.currentOrderStatus} sang ${params.targetOrderStatus}.`,
    );
  }

  if (
    params.targetOrderStatus === 'CONFIRMED' &&
    params.paymentMethod === 'BANK_TRANSFER' &&
    params.paymentStatus !== 'PAID'
  ) {
    throw new AppError(
      409,
      'UNPAID_PREPAID_ORDER',
      'Đơn hàng chuyển khoản chưa được xác nhận thanh toán PAID.',
    );
  }

  if (
    params.targetOrderStatus === 'COMPLETED' &&
    params.paymentMethod === 'COD' &&
    params.paymentStatus === 'UNPAID' &&
    !params.codCollected
  ) {
    throw new AppError(
      400,
      'COD_COLLECTION_REQUIRED',
      'Đơn hàng COD cần xác nhận đã thu tiền (codCollected=true) trước khi hoàn tất.',
    );
  }
}

export async function cancelOrderByCustomer(
  prisma: PrismaClient,
  params: {
    orderCode: string;
    tokenHash?: string;
    userId?: string;
    reason?: string;
  },
) {
  return withPgTransactionRetry(prisma, async (tx) => {
    const dbNow = await getDbNow(tx);

    const lockedOrders = await tx.$queryRaw<
      Array<{
        id: string;
        order_code: string;
        user_id: string | null;
        access_token_hash: string;
        access_token_expires_at: Date;
        payment_method: PaymentMethod;
        order_status: OrderStatus;
        payment_status: OrderPaymentStatus;
      }>
    >`
      SELECT id, order_code, user_id, access_token_hash, access_token_expires_at,
             payment_method, order_status, payment_status
      FROM orders
      WHERE order_code = ${params.orderCode}
      FOR UPDATE
    `;

    const order = lockedOrders[0];
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
    }

    const isOwner = Boolean(params.userId && order.user_id && order.user_id === params.userId);
    const hasValidToken = Boolean(
      params.tokenHash &&
        timingSafeEqualSecret(params.tokenHash, order.access_token_hash) &&
        dbNow <= new Date(order.access_token_expires_at),
    );

    if (!isOwner && !hasValidToken) {
      if (params.tokenHash) {
        throw new AppError(
          403,
          'INVALID_OR_EXPIRED_ORDER_TOKEN',
          'Mã xác thực đơn hàng không hợp lệ hoặc đã hết hạn.',
        );
      }
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền hủy đơn hàng này.');
    }

    await lazyExpireOrderAttempts(tx, order.id, dbNow);

    // Re-read payment_status after lazy expiration
    const refreshed = await tx.order.findUniqueOrThrow({
      where: { id: order.id },
    });

    if (refreshed.orderStatus === 'CANCELLED') {
      throw new AppError(409, 'ALREADY_CANCELLED', 'Đơn hàng này đã được hủy trước đó.');
    }

    if (refreshed.paymentStatus === 'PAID') {
      if (refreshed.orderStatus === 'PLACED') {
        throw new AppError(
          409,
          'PAID_ORDER_MANUAL_REFUND',
          'Đơn hàng đã thanh toán không thể tự hủy trực tuyến. Vui lòng liên hệ hỗ trợ để xử lý hoàn tiền.',
        );
      }
      throw new AppError(
        409,
        'CANNOT_CANCEL_PAID',
        'Không thể hủy đơn hàng đã thanh toán.',
      );
    }

    const canCancelPendingPayment = refreshed.orderStatus === 'PENDING_PAYMENT';
    const canCancelUnpaidCod =
      refreshed.orderStatus === 'PLACED' &&
      refreshed.paymentMethod === 'COD' &&
      refreshed.paymentStatus === 'UNPAID';

    if (!canCancelPendingPayment && !canCancelUnpaidCod) {
      throw new AppError(
        409,
        'CANNOT_CANCEL_IN_FULFILLMENT',
        'Đơn hàng đã vào quy trình xử lý/giao hàng nên không thể tự hủy.',
      );
    }

    const updatedOrder = await tx.order.update({
      where: { id: refreshed.id },
      data: {
        orderStatus: 'CANCELLED',
        note: params.reason
          ? [refreshed.note, `[Lý do hủy: ${params.reason}]`].filter(Boolean).join(' | ')
          : refreshed.note,
        updatedAt: dbNow,
      },
      select: {
        id: true,
        orderCode: true,
        orderStatus: true,
        paymentStatus: true,
        paymentMethod: true,
        subtotal: true,
        discountAmount: true,
        productDiscountAmount: true,
        shippingDiscountAmount: true,
        shippingFee: true,
        totalAmount: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    await tx.paymentAttempt.updateMany({
      where: { orderId: refreshed.id, status: 'PENDING' },
      data: { status: 'CANCELLED', updatedAt: dbNow },
    });

    const releasedReservationsCount = await releaseOrderReservationsOnce(
      tx,
      refreshed.id,
      'RELEASED',
      ['HELD', 'COMMITTED'],
      dbNow,
      {
        onBeforeRestoreStock: async () => {
          await releaseOrderCouponsOnce(tx, refreshed.id, ['RESERVED', 'REDEEMED'], dbNow);
        },
      },
    );

    await releaseOrderCouponsOnce(tx, refreshed.id, ['RESERVED', 'REDEEMED'], dbNow);

    await recordOrderStatusHistory(tx, {
      orderId: refreshed.id,
      previousStatus: refreshed.orderStatus,
      newStatus: 'CANCELLED',
      actorType: 'CUSTOMER',
      actorUserId: params.userId ?? refreshed.userId ?? null,
      eventKey: 'order_cancelled_by_customer',
      note: params.reason
        ? `Khách hàng hủy đơn: ${params.reason.slice(0, 200)}`
        : 'Khách hàng đã hủy đơn hàng.',
      createdAt: dbNow,
    });

    if (refreshed.userId) {
      await createNotificationOnce(tx, {
        userId: refreshed.userId,
        type: 'ORDER',
        title: 'Đơn hàng đã được hủy',
        message: `Đơn hàng ${refreshed.orderCode} đã được hủy theo yêu cầu của bạn.`,
        referenceType: 'ORDER',
        referenceId: refreshed.orderCode,
        actionUrl: `/account/orders/${refreshed.orderCode}`,
        eventKey: `order_cancelled_${refreshed.id}`,
        createdAt: dbNow,
      });
    }

    return {
      order: updatedOrder,
      releasedReservationsCount,
    };
  });
}

export async function advanceOrderStatus(
  prisma: PrismaClient,
  params: {
    orderCode: string;
    targetStatus: FulfillmentTargetStatus;
    codCollected?: boolean;
    adminUserId?: string | null;
  },
) {
  return withPgTransactionRetry(prisma, async (tx) => {
    const dbNow = await getDbNow(tx);

    const lockedOrders = await tx.$queryRaw<
      Array<{
        id: string;
        order_code: string;
        user_id: string | null;
        payment_method: PaymentMethod;
        order_status: OrderStatus;
        payment_status: OrderPaymentStatus;
      }>
    >`
      SELECT id, order_code, user_id, payment_method, order_status, payment_status
      FROM orders
      WHERE order_code = ${params.orderCode}
      FOR UPDATE
    `;

    const order = lockedOrders[0];
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
    }

    assertCanTransitionFulfillment({
      currentOrderStatus: order.order_status,
      targetOrderStatus: params.targetStatus,
      paymentMethod: order.payment_method,
      paymentStatus: order.payment_status,
      codCollected: params.codCollected,
    });

    const nextPaymentStatus: OrderPaymentStatus =
      params.targetStatus === 'COMPLETED' &&
      order.payment_method === 'COD' &&
      order.payment_status === 'UNPAID' &&
      params.codCollected
        ? 'PAID'
        : order.payment_status;

    const updated = await tx.order.update({
      where: { id: order.id },
      data: {
        orderStatus: params.targetStatus,
        paymentStatus: nextPaymentStatus,
        updatedAt: dbNow,
      },
      select: {
        id: true,
        orderCode: true,
        orderStatus: true,
        paymentStatus: true,
        paymentMethod: true,
        totalAmount: true,
        updatedAt: true,
      },
    });

    await recordOrderStatusHistory(tx, {
      orderId: order.id,
      previousStatus: order.order_status,
      newStatus: params.targetStatus,
      actorType: 'ADMIN',
      actorUserId: params.adminUserId ?? null,
      eventKey: `order_status_${params.targetStatus.toLowerCase()}`,
      note: `Đơn hàng ${STATUS_LABELS_VI[params.targetStatus]}.`,
      createdAt: dbNow,
    });

    if (order.user_id) {
      await createNotificationOnce(tx, {
        userId: order.user_id,
        type: 'ORDER',
        title: `Cập nhật đơn hàng ${order.order_code}`,
        message: `Đơn hàng ${order.order_code} ${STATUS_LABELS_VI[params.targetStatus]}.`,
        referenceType: 'ORDER',
        referenceId: order.order_code,
        actionUrl: `/account/orders/${order.order_code}`,
        eventKey: `order_status_${order.id}_${params.targetStatus}`,
        createdAt: dbNow,
      });
    }

    return updated;
  });
}
