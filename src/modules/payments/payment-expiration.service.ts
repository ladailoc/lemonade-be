import type { Prisma, PrismaClient } from '@prisma/client';
import { releaseOrderReservationsOnce } from '../orders/inventory.service';

export async function getDbNow(
  tx: Prisma.TransactionClient | PrismaClient,
): Promise<Date> {
  const rows = await tx.$queryRaw<Array<{ db_now: Date }>>`SELECT NOW() AS db_now`;
  const row = rows[0];
  return row ? new Date(row.db_now) : new Date();
}

/**
 * Lazy expiration check executed inside an existing transaction (BR-EXP-02).
 * Locks overdue PENDING attempts for the given order, transitions them & Order.paymentStatus
 * to EXPIRED, and releases HELD inventory reservations once.
 */
export async function lazyExpireOrderAttempts(
  tx: Prisma.TransactionClient,
  orderId: string,
  dbNow: Date,
): Promise<{ expiredAttemptsCount: number; releasedReservationsCount: number }> {
  const overdueAttempts = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id
    FROM payment_attempts
    WHERE order_id = ${orderId}::uuid
      AND status = 'PENDING'::"PaymentAttemptStatus"
      AND expires_at < ${dbNow}
    FOR UPDATE
  `;

  if (overdueAttempts.length === 0) {
    return { expiredAttemptsCount: 0, releasedReservationsCount: 0 };
  }

  const attemptIds = overdueAttempts.map((a) => a.id);

  await tx.paymentAttempt.updateMany({
    where: { id: { in: attemptIds }, status: 'PENDING' },
    data: { status: 'EXPIRED', updatedAt: dbNow },
  });

  await tx.order.updateMany({
    where: {
      id: orderId,
      orderStatus: 'PENDING_PAYMENT',
      paymentStatus: 'PENDING',
    },
    data: {
      paymentStatus: 'EXPIRED',
      updatedAt: dbNow,
    },
  });

  const releasedReservationsCount = await releaseOrderReservationsOnce(
    tx,
    orderId,
    'EXPIRED',
    ['HELD'],
    dbNow,
  );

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
 * Scheduled & external-cron cleanup job (BR-EXP-03, BR-EXP-05, BR-IDEM-05).
 * Uses FOR UPDATE SKIP LOCKED so concurrent workers/cron invocations never collide or double-release.
 */
export async function runExpirationCleanupJob(
  prisma: PrismaClient,
): Promise<ExpirationJobResult> {
  return prisma.$transaction(async (tx) => {
    const dbNow = await getDbNow(tx);

    // 1. Expire overdue PENDING PaymentAttempts + release HELD reservations once
    const overdueAttempts = await tx.$queryRaw<Array<{ id: string; order_id: string }>>`
      SELECT id, order_id
      FROM payment_attempts
      WHERE status = 'PENDING'::"PaymentAttemptStatus"
        AND expires_at < ${dbNow}
      FOR UPDATE SKIP LOCKED
    `;

    let releasedReservationsCount = 0;
    if (overdueAttempts.length > 0) {
      const attemptIds = overdueAttempts.map((a) => a.id);
      const affectedOrderIds = Array.from(new Set(overdueAttempts.map((a) => a.order_id)));

      await tx.paymentAttempt.updateMany({
        where: { id: { in: attemptIds }, status: 'PENDING' },
        data: { status: 'EXPIRED', updatedAt: dbNow },
      });

      for (const orderId of affectedOrderIds) {
        await tx.order.updateMany({
          where: {
            id: orderId,
            orderStatus: 'PENDING_PAYMENT',
            paymentStatus: 'PENDING',
          },
          data: {
            paymentStatus: 'EXPIRED',
            updatedAt: dbNow,
          },
        });

        releasedReservationsCount += await releaseOrderReservationsOnce(
          tx,
          orderId,
          'EXPIRED',
          ['HELD'],
          dbNow,
        );
      }
    }

    // 2. Cancel stale PENDING_PAYMENT orders older than 24 hours (BR-EXP-05)
    const staleOrders = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM orders
      WHERE order_status = 'PENDING_PAYMENT'::"OrderStatus"
        AND payment_status <> 'PAID'::"OrderPaymentStatus"
        AND created_at < (${dbNow} - INTERVAL '24 hours')
      FOR UPDATE SKIP LOCKED
    `;

    let cancelledStaleOrdersCount = 0;
    for (const staleOrder of staleOrders) {
      const updated = await tx.order.updateMany({
        where: {
          id: staleOrder.id,
          orderStatus: 'PENDING_PAYMENT',
          paymentStatus: { not: 'PAID' },
        },
        data: {
          orderStatus: 'CANCELLED',
          updatedAt: dbNow,
        },
      });
      if (updated.count > 0) {
        cancelledStaleOrdersCount += updated.count;
        await tx.paymentAttempt.updateMany({
          where: { orderId: staleOrder.id, status: 'PENDING' },
          data: { status: 'EXPIRED', updatedAt: dbNow },
        });
        releasedReservationsCount += await releaseOrderReservationsOnce(
          tx,
          staleOrder.id,
          'EXPIRED',
          ['HELD'],
          dbNow,
        );
      }
    }

    // 3. Purge expired IdempotencyRecord entries (BR-IDEM-05)
    const purgedIdempotency = await tx.idempotencyRecord.deleteMany({
      where: {
        expiresAt: { lt: dbNow },
      },
    });

    return {
      expiredAttemptsCount: overdueAttempts.length,
      releasedReservationsCount,
      cancelledStaleOrdersCount,
      purgedIdempotencyCount: purgedIdempotency.count,
      executedAt: dbNow.toISOString(),
    };
  });
}
