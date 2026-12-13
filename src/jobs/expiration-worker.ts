import { prisma } from '../config/prisma';
import { runExpirationCleanupJob } from '../modules/payments/payment-expiration.service';

const EXPIRATION_INTERVAL_MS = 60_000;

let intervalHandle: NodeJS.Timeout | null = null;
let isRunning = false;

export function startExpirationWorker(): void {
  if (intervalHandle) return;

  intervalHandle = setInterval(() => {
    if (isRunning) return;
    isRunning = true;
    runExpirationCleanupJob(prisma)
      .then((result) => {
        if (
          result.expiredAttemptsCount > 0 ||
          result.releasedReservationsCount > 0 ||
          result.cancelledStaleOrdersCount > 0
        ) {
          console.log('[expiration-worker]', JSON.stringify(result));
        }
      })
      .catch((err) => {
        console.error('[expiration-worker] Error:', err instanceof Error ? err.message : err);
      })
      .finally(() => {
        isRunning = false;
      });
  }, EXPIRATION_INTERVAL_MS);

  intervalHandle.unref();
}

export function stopExpirationWorker(): void {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}
