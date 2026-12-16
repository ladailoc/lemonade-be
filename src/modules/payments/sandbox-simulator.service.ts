import { Prisma } from '@prisma/client';
import type {
  OrderPaymentStatus,
  OrderStatus,
  PaymentAttemptStatus,
  PaymentMethod,
  PrismaClient,
} from '@prisma/client';
import { SITE_CONFIG } from '../../config/site-config';
import { withPgTransactionRetry } from '../../lib/pg-retry';
import { AppError } from '../../middleware/error-handler';
import { redeemOrderCouponsOnce, releaseOrderCouponsOnce } from '../orders/coupon.helper';
import {
  commitOrderHeldReservations,
  releaseOrderReservationsOnce,
} from '../orders/inventory.service';
import { createNotificationOnce, recordOrderStatusHistory } from '../orders/order-history.helper';
import { getDbNow } from './payment-expiration.service';

export interface SimulatePaymentInput {
  orderCode: string;
  paymentCode: string;
  transactionId: string;
  amount: number;
  outcome: 'SUCCESS' | 'FAIL' | 'EXPIRE';
  failureReason?: string;
}

interface LockedOrderRow {
  id: string;
  order_code: string;
  user_id: string | null;
  order_status: OrderStatus;
  payment_status: OrderPaymentStatus;
  payment_method: PaymentMethod;
  total_amount: number;
}

interface LockedAttemptRow {
  id: string;
  order_id: string;
  payment_code: string;
  attempt_number: number;
  method: PaymentMethod;
  status: PaymentAttemptStatus;
  amount: number;
  expires_at: Date;
}

export async function simulateSandboxPayment(
  prisma: PrismaClient,
  input: SimulatePaymentInput,
) {
  let txResult:
    | {
        committedError: { statusCode: number; code: string; message: string };
      }
    | {
        committedError?: undefined;
        payload: {
          sandboxBanner: string;
          order: Record<string, unknown>;
          paymentAttempt: Record<string, unknown>;
        };
      };

  try {
    txResult = await withPgTransactionRetry(prisma, async (tx) => {
      const dbNow = await getDbNow(tx);

      const lockedOrders = await tx.$queryRaw<LockedOrderRow[]>`
        SELECT id, order_code, user_id, order_status, payment_status, payment_method, total_amount
        FROM orders
        WHERE order_code = ${input.orderCode}
        FOR UPDATE
      `;
      const order = lockedOrders[0];
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
      }

      const lockedAttempts = await tx.$queryRaw<LockedAttemptRow[]>`
        SELECT id, order_id, payment_code, attempt_number, method, status, amount, expires_at
        FROM payment_attempts
        WHERE payment_code = ${input.paymentCode}
        FOR UPDATE
      `;
      const attempt = lockedAttempts[0];
      if (!attempt || attempt.order_id !== order.id) {
        throw new AppError(
          404,
          'PAYMENT_ATTEMPT_NOT_FOUND',
          'Không tìm thấy phiên thanh toán khớp với đơn hàng.',
        );
      }

      if (order.payment_status === 'PAID') {
        throw new AppError(409, 'ALREADY_PAID', 'Đơn hàng này đã được thanh toán trước đó.');
      }

      if (attempt.status !== 'PENDING') {
        throw new AppError(
          409,
          'ATTEMPT_NOT_PENDING',
          `Phiên thanh toán hiện ở trạng thái ${attempt.status}, không thể xác nhận lại.`,
        );
      }

      const duplicateTx = await tx.paymentAttempt.findFirst({
        where: { transactionId: input.transactionId },
        select: { id: true },
      });
      if (duplicateTx) {
        throw new AppError(
          409,
          'DUPLICATE_TRANSACTION',
          'Mã giao dịch (transactionId) này đã được sử dụng trước đó.',
        );
      }

      // Server-time authority check: if already past expiresAt, commit EXPIRED & release stock + coupon once
      if (dbNow > new Date(attempt.expires_at)) {
        await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: { status: 'EXPIRED', updatedAt: dbNow },
        });
        await tx.order.update({
          where: { id: order.id },
          data: { paymentStatus: 'EXPIRED', updatedAt: dbNow },
        });
        await releaseOrderReservationsOnce(tx, order.id, 'EXPIRED', ['HELD'], dbNow, {
          onBeforeRestoreStock: async () => {
            await releaseOrderCouponsOnce(tx, order.id, ['RESERVED'], dbNow);
          },
        });
        await releaseOrderCouponsOnce(tx, order.id, ['RESERVED'], dbNow);

        return {
          committedError: {
            statusCode: 409,
            code: 'PAYMENT_EXPIRED',
            message: 'Phiên thanh toán đã hết hạn (quá 15 phút theo giờ máy chủ).',
          },
        };
      }

      if (input.outcome === 'EXPIRE') {
        const updatedAttempt = await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: { status: 'EXPIRED', updatedAt: dbNow },
          select: {
            id: true,
            paymentCode: true,
            attemptNumber: true,
            method: true,
            status: true,
            amount: true,
            isSandbox: true,
            transactionId: true,
            failureReason: true,
            expiresAt: true,
            verifiedAt: true,
          },
        });
        const updatedOrder = await tx.order.update({
          where: { id: order.id },
          data: { paymentStatus: 'EXPIRED', updatedAt: dbNow },
          select: {
            id: true,
            orderCode: true,
            orderStatus: true,
            paymentStatus: true,
            paymentMethod: true,
            totalAmount: true,
          },
        });
        await releaseOrderReservationsOnce(tx, order.id, 'EXPIRED', ['HELD'], dbNow, {
          onBeforeRestoreStock: async () => {
            await releaseOrderCouponsOnce(tx, order.id, ['RESERVED'], dbNow);
          },
        });
        await releaseOrderCouponsOnce(tx, order.id, ['RESERVED'], dbNow);

        return {
          payload: {
            sandboxBanner: SITE_CONFIG.payment.sandboxBanner,
            order: updatedOrder,
            paymentAttempt: {
              ...updatedAttempt,
              expiresAt: updatedAttempt.expiresAt.toISOString(),
              verifiedAt: null,
            },
          },
        };
      }

      if (input.outcome === 'FAIL') {
        const updatedAttempt = await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: {
            status: 'FAILED',
            transactionId: input.transactionId,
            failureReason: input.failureReason?.trim() || 'SIMULATED_PAYMENT_FAILURE',
            updatedAt: dbNow,
          },
          select: {
            id: true,
            paymentCode: true,
            attemptNumber: true,
            method: true,
            status: true,
            amount: true,
            isSandbox: true,
            transactionId: true,
            failureReason: true,
            expiresAt: true,
            verifiedAt: true,
          },
        });
        const updatedOrder = await tx.order.update({
          where: { id: order.id },
          data: { paymentStatus: 'FAILED', updatedAt: dbNow },
          select: {
            id: true,
            orderCode: true,
            orderStatus: true,
            paymentStatus: true,
            paymentMethod: true,
            totalAmount: true,
          },
        });

        return {
          payload: {
            sandboxBanner: SITE_CONFIG.payment.sandboxBanner,
            order: updatedOrder,
            paymentAttempt: {
              ...updatedAttempt,
              expiresAt: updatedAttempt.expiresAt.toISOString(),
              verifiedAt: null,
            },
          },
        };
      }

      // outcome === 'SUCCESS' -> verify exact amount (TC44)
      if (input.amount !== order.total_amount) {
        await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: {
            status: 'FAILED',
            transactionId: input.transactionId,
            failureReason: 'AMOUNT_MISMATCH',
            updatedAt: dbNow,
          },
        });
        await tx.order.update({
          where: { id: order.id },
          data: { paymentStatus: 'FAILED', updatedAt: dbNow },
        });

        return {
          committedError: {
            statusCode: 400,
            code: 'AMOUNT_MISMATCH',
            message: `Số tiền thanh toán (${input.amount.toLocaleString('vi-VN')}đ) không khớp tổng đơn hàng (${order.total_amount.toLocaleString('vi-VN')}đ).`,
          },
        };
      }

      const succeededAttempt = await tx.paymentAttempt.update({
        where: { id: attempt.id },
        data: {
          status: 'SUCCEEDED',
          transactionId: input.transactionId,
          verifiedAt: dbNow,
          failureReason: null,
          updatedAt: dbNow,
        },
        select: {
          id: true,
          paymentCode: true,
          attemptNumber: true,
          method: true,
          status: true,
          amount: true,
          isSandbox: true,
          transactionId: true,
          failureReason: true,
          expiresAt: true,
          verifiedAt: true,
        },
      });

      const paidOrder = await tx.order.update({
        where: { id: order.id },
        data: {
          paymentStatus: 'PAID',
          orderStatus: 'PLACED',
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
        },
      });

      await commitOrderHeldReservations(tx, order.id, dbNow);
      await redeemOrderCouponsOnce(tx, order.id, dbNow);

      await recordOrderStatusHistory(tx, {
        orderId: order.id,
        previousStatus: order.order_status,
        newStatus: 'PLACED',
        actorType: 'PAYMENT_VERIFIER',
        eventKey: `payment_verified_${attempt.payment_code}`,
        note: 'Xác nhận thanh toán thành công qua Sandbox.',
        createdAt: dbNow,
      });

      if (order.user_id) {
        await createNotificationOnce(tx, {
          userId: order.user_id,
          type: 'PAYMENT',
          title: 'Thanh toán thành công',
          message: `Đơn hàng ${order.order_code} đã được xác nhận thanh toán thành công.`,
          referenceType: 'ORDER',
          referenceId: order.order_code,
          actionUrl: `/account/orders/${order.order_code}`,
          eventKey: `payment_paid_${order.id}`,
          createdAt: dbNow,
        });
      }

      return {
        payload: {
          sandboxBanner: SITE_CONFIG.payment.sandboxBanner,
          order: paidOrder,
          paymentAttempt: {
            ...succeededAttempt,
            expiresAt: succeededAttempt.expiresAt.toISOString(),
            verifiedAt: succeededAttempt.verifiedAt
              ? succeededAttempt.verifiedAt.toISOString()
              : null,
          },
        },
      };
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError(
        409,
        'DUPLICATE_TRANSACTION',
        'Mã giao dịch (transactionId) này đã được sử dụng trước đó.',
      );
    }
    throw err;
  }

  if (txResult.committedError) {
    throw new AppError(
      txResult.committedError.statusCode,
      txResult.committedError.code,
      txResult.committedError.message,
    );
  }

  return txResult.payload;
}
