import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';

const RETRYABLE_PG_STATES = new Set(['40001', '40P01']);

/**
 * Determines whether a thrown error corresponds to PostgreSQL serialization failure (40001)
 * or deadlock detected (40P01), including Prisma P2034 write-conflict wrappers.
 */
export function isRetryablePgError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2034') {
    return true;
  }

  const record = err as {
    code?: unknown;
    message?: unknown;
    meta?: { code?: unknown; cause?: { code?: unknown } };
    cause?: { code?: unknown };
  };

  const candidateCodes = [
    record.code,
    record.meta?.code,
    record.meta?.cause?.code,
    record.cause?.code,
  ];
  for (const code of candidateCodes) {
    if (typeof code === 'string' && RETRYABLE_PG_STATES.has(code.toUpperCase())) {
      return true;
    }
  }

  if (typeof record.message === 'string') {
    return /\b(40001|40P01)\b|deadlock detected|could not serialize access/i.test(
      record.message,
    );
  }

  return false;
}

function computeExponentialJitterMs(attemptIndex: number): number {
  const minDelayMs = 20;
  const maxDelayMs = 80;
  const ceiling = Math.min(maxDelayMs, minDelayMs * 2 ** attemptIndex);
  return Math.floor(minDelayMs + Math.random() * (ceiling - minDelayMs + 1));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Executes a Prisma interactive transaction with automatic retry on PostgreSQL
 * serialization failures (40001) and deadlocks (40P01) using 20-80ms exponential jitter.
 */
export async function withPgTransactionRetry<T>(
  prisma: PrismaClient,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  maxRetries = 3,
): Promise<T> {
  let attempt = 0;

  while (true) {
    try {
      return await prisma.$transaction(fn);
    } catch (err) {
      if (!isRetryablePgError(err) || attempt >= maxRetries) {
        throw err;
      }
      const delayMs = computeExponentialJitterMs(attempt);
      attempt += 1;
      await sleep(delayMs);
    }
  }
}
