import type { OrderPaymentStatus, OrderStatus, Prisma, PrismaClient } from '@prisma/client';
import { withPgTransactionRetry } from '../../lib/pg-retry';
import { releaseOrderCouponsOnce } from '../orders/coupon.helper';
import { releaseOrderReservationsOnce } from '../orders/inventory.service';
import { createNotificationOnce, recordOrderStatusHistory } from '../orders/order-history.helper';

export async function getDbNow(
  tx: Prisma.TransactionClient | PrismaClient,
): Promise<Date> {
  const rows = await tx.$queryRaw<Array<{ db_now: Date }>>`SELECT NOW() AS db_now`;
  const row = rows[0];
  return row ? new Date(row.db_now) : new Date();
}

interface LockedOrderExpirationRow {
  id: string;
  order_code: string;
  user_id: string | null;
  order_status: OrderStatus;
  payment_status: OrderPaymentStatus;
  created_at: Date;
}

/**
 * Lazy expiration check executed inside an existing transaction (BR-EXP-02, V4.1).
 * Enforces canonical lock order:
 * orders -> payment_attempts -> inventory_reservations -> coupon_redemptions -> coupons -> products/variants.
 * Step A expires overdue PENDING PaymentAttempts.
 * Step B independently expires overdue HELD InventoryReservations (e.g., FAILED attempts past 15m)
 * and releases RESERVED CouponRedemptions once when order.paymentStatus !== 'PAID'.
 */
export async function lazyExpireOrderAttempts(
  tx: Prisma.TransactionClient,
  orderId: string,
  dbNow: Date,
): Promise<{ expiredAttemptsCount: number; releasedReservationsCount: number }> {
  const lockedOrders = await tx.$queryRaw<
    Array<{ id: string; order_status: OrderStatus; payment_status: OrderPaymentStatus }>
  >`
    SELECT id, order_status, payment_status
    FROM orders
    WHERE id = ${orderId}::uuid
    FOR UPDATE
  `;

  const order = lockedOrders[0];
  if (!order || order.payment_status === 'PAID') {
    return { expiredAttemptsCount: 0, releasedReservationsCount: 0 };
  }

  // Step A: Lock & expire overdue PENDING PaymentAttempts
  const overdueAttempts = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id
    FROM payment_attempts
    WHERE order_id = ${orderId}::uuid
      AND status = 'PENDING'::"PaymentAttemptStatus"
      AND expires_at < ${dbNow}
    ORDER BY id ASC
    FOR UPDATE
  `;

  if (overdueAttempts.length > 0) {
    const attemptIds = overdueAttempts.map((a) => a.id);

    await tx.paymentAttempt.updateMany({
      where: { id: { in: attemptIds }, status: 'PENDING' },
      data: { status: 'EXPIRED', updatedAt: dbNow },
    });

    if (order.order_status === 'PENDING_PAYMENT' && order.payment_status === 'PENDING') {
      await tx.order.update({
        where: { id: orderId },
        data: { paymentStatus: 'EXPIRED', updatedAt: dbNow },
      });
    }
  }

  // Step B (INDEPENDENT of PaymentAttempt.status):
  // Release HELD reservations if overdue attempts expired OR reservation expires_at < dbNow (e.g. FAILED attempt)
  let releasedReservationsCount = 0;
  if (order.order_status !== 'CANCELLED') {
    releasedReservationsCount = await releaseOrderReservationsOnce(
      tx,
      orderId,
      'EXPIRED',
      ['HELD'],
      dbNow,
      {
        onlyExpiredBefore: overdueAttempts.length > 0 ? undefined : dbNow,
        onBeforeRestoreStock: async () => {
          await releaseOrderCouponsOnce(tx, orderId, ['RESERVED'], dbNow);
        },
      },
    );
  }

  return {
    expiredAttemptsCount: overdueAttempts.length,
    releasedReservationsCount,
  };
}

export interface ExpirationJobResult {
  expiredAttemptsCount: number;
  releasedReservationsCount: number;
  cancelledStaleOrdersCount: number;
  purgedIdempotencyCount: number;
  executedAt: string;
}

/**
 * Scheduled & external-cron cleanup job (BR-EXP-03, BR-EXP-05, BR-IDEM-05, V4.1).
 * Locks orders in ascending UUID order with FOR UPDATE SKIP LOCKED and follows canonical lock order:
 * orders -> payment_attempts -> inventory_reservations -> coupon_redemptions -> coupons -> products/variants.
 */
export async function runExpirationCleanupJob(
  prisma: PrismaClient,
): Promise<ExpirationJobResult> {
  return withPgTransactionRetry(prisma, async (tx) => {
    const dbNow = await getDbNow(tx);
    const staleCutoff = new Date(dbNow.getTime() - 24 * 60 * 60 * 1000);

    const [attemptCandidates, reservationCandidates, staleOrderCandidates] = await Promise.all([
      tx.$queryRaw<Array<{ order_id: string }>>`
        SELECT DISTINCT order_id
        FROM payment_attempts
        WHERE status = 'PENDING'::"PaymentAttemptStatus"
          AND expires_at < ${dbNow}
      `,
      tx.$queryRaw<Array<{ order_id: string }>>`
        SELECT DISTINCT order_id
        FROM inventory_reservations
        WHERE status = 'HELD'::"InventoryReservationStatus"
          AND expires_at IS NOT NULL
          AND expires_at < ${dbNow}
      `,
      tx.$queryRaw<Array<{ order_id: string }>>`
        SELECT id AS order_id
        FROM orders
        WHERE order_status = 'PENDING_PAYMENT'::"OrderStatus"
          AND payment_status <> 'PAID'::"OrderPaymentStatus"
          AND created_at < ${staleCutoff}
      `,
    ]);

    const candidateOrderIds = Array.from(
      new Set([
        ...attemptCandidates.map((r) => r.order_id),
        ...reservationCandidates.map((r) => r.order_id),
        ...staleOrderCandidates.map((r) => r.order_id),
      ]),
    ).sort((a, b) => a.localeCompare(b));

    let expiredAttemptsCount = 0;
    let releasedReservationsCount = 0;
    let cancelledStaleOrdersCount = 0;

    if (candidateOrderIds.length > 0) {
      const lockedOrders = await tx.$queryRaw<LockedOrderExpirationRow[]>`
        SELECT id, order_code, user_id, order_status, payment_status, created_at
        FROM orders
        WHERE id = ANY(${candidateOrderIds}::uuid[])
        ORDER BY id ASC
        FOR UPDATE SKIP LOCKED
      `;

      for (const order of lockedOrders) {
        if (order.payment_status === 'PAID') {
          continue;
        }

        // Step A: Expire overdue PENDING PaymentAttempts for this order
        const overdueAttempts = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id
          FROM payment_attempts
          WHERE order_id = ${order.id}::uuid
            AND status = 'PENDING'::"PaymentAttemptStatus"
            AND expires_at < ${dbNow}
          ORDER BY id ASC
          FOR UPDATE
        `;

        if (overdueAttempts.length > 0) {
          expiredAttemptsCount += overdueAttempts.length;
          const attemptIds = overdueAttempts.map((a) => a.id);

          await tx.paymentAttempt.updateMany({
            where: { id: { in: attemptIds }, status: 'PENDING' },
            data: { status: 'EXPIRED', updatedAt: dbNow },
          });

          if (order.order_status === 'PENDING_PAYMENT' && order.payment_status === 'PENDING') {
            await tx.order.update({
              where: { id: order.id },
              data: { paymentStatus: 'EXPIRED', updatedAt: dbNow },
            });
          }
        }

        // Step B (INDEPENDENT of PaymentAttempt.status):
        // Expire overdue HELD InventoryReservations (including FAILED attempts past 15m) & release coupons
        if (order.order_status !== 'CANCELLED') {
          releasedReservationsCount += await releaseOrderReservationsOnce(
            tx,
            order.id,
            'EXPIRED',
            ['HELD'],
            dbNow,
            {
              onlyExpiredBefore: overdueAttempts.length > 0 ? undefined : dbNow,
              onBeforeRestoreStock: async () => {
                await releaseOrderCouponsOnce(tx, order.id, ['RESERVED'], dbNow);
              },
            },
          );
        }

        // Step C: Cancel stale PENDING_PAYMENT orders older than 24h
        if (
          order.order_status === 'PENDING_PAYMENT' &&
          new Date(order.created_at) < staleCutoff
        ) {
          await tx.order.update({
            where: { id: order.id },
            data: {
              orderStatus: 'CANCELLED',
              updatedAt: dbNow,
            },
          });

          const remainingPendingAttempts = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id
            FROM payment_attempts
            WHERE order_id = ${order.id}::uuid
              AND status = 'PENDING'::"PaymentAttemptStatus"
            ORDER BY id ASC
            FOR UPDATE
          `;
          if (remainingPendingAttempts.length > 0) {
            await tx.paymentAttempt.updateMany({
              where: {
                id: { in: remainingPendingAttempts.map((a) => a.id) },
                status: 'PENDING',
              },
              data: { status: 'EXPIRED', updatedAt: dbNow },
            });
          }

          releasedReservationsCount += await releaseOrderReservationsOnce(
            tx,
            order.id,
            'EXPIRED',
            ['HELD'],
            dbNow,
            {
              onBeforeRestoreStock: async () => {
                await releaseOrderCouponsOnce(tx, order.id, ['RESERVED'], dbNow);
              },
            },
          );

          await releaseOrderCouponsOnce(tx, order.id, ['RESERVED'], dbNow);

          await recordOrderStatusHistory(tx, {
            orderId: order.id,
            previousStatus: 'PENDING_PAYMENT',
            newStatus: 'CANCELLED',
            actorType: 'SYSTEM',
            eventKey: 'order_expired_24h',
            note: 'Đơn hàng tự động hủy do quá hạn thanh toán 24 giờ.',
            createdAt: dbNow,
          });

          if (order.user_id) {
            await createNotificationOnce(tx, {
              userId: order.user_id,
              type: 'ORDER',
              title: 'Đơn hàng đã tự động hủy',
              message: `Đơn hàng ${order.order_code} đã tự động hủy do quá hạn thanh toán 24 giờ.`,
              referenceType: 'ORDER',
              referenceId: order.order_code,
              actionUrl: `/account/orders/${order.order_code}`,
              eventKey: `order_cancelled_24h_${order.id}`,
              createdAt: dbNow,
            });
          }

          cancelledStaleOrdersCount += 1;
        }
      }
    }

    // Step D: Purge expired IdempotencyRecord entries (BR-IDEM-05)
    const purgedIdempotency = await tx.idempotencyRecord.deleteMany({
      where: {
        expiresAt: { lt: dbNow },
      },
    });

    return {
      expiredAttemptsCount,
      releasedReservationsCount,
      cancelledStaleOrdersCount,
      purgedIdempotencyCount: purgedIdempotency.count,
      executedAt: dbNow.toISOString(),
    };
  });
}
