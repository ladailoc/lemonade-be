import { Prisma, type PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { getPublicSiteConfig, SITE_CONFIG } from '../../src/config/site-config';
import {
  generateOrderAccessToken,
  generateOrderCode,
  generatePaymentCode,
  timingSafeEqualSecret,
} from '../../src/lib/crypto';
import { isRetryablePgError, withPgTransactionRetry } from '../../src/lib/pg-retry';
import { AppError } from '../../src/middleware/error-handler';
import {
  redactHeaders,
  redactSensitiveData,
} from '../../src/middleware/request-logger';
import { assertCanTransitionFulfillment } from '../../src/modules/orders/order-status.service';

describe('Site config, fulfillment state guards, crypto, PG retry & log redaction', () => {
  it('exposes official Nhóm 4 metadata & shipping rules from centralized site-config', () => {
    expect(SITE_CONFIG.groupName).toBe('Nhóm 4');
    expect(SITE_CONFIG.members).toHaveLength(11);
    expect(SITE_CONFIG.lecturer).toBe('TS. Vũ Thị Nữ');
    expect(SITE_CONFIG.email).toBe('hathibao2006@gmail.com');
    expect(SITE_CONFIG.phone).toBe('0355608016');
    expect(SITE_CONFIG.shippingFee).toBe(30000);
    expect(SITE_CONFIG.freeShipThreshold).toBe(500000);

    const publicCfg = getPublicSiteConfig();
    expect(publicCfg.groupInfo.members).toHaveLength(11);
    expect(publicCfg.payment.sandboxBanner).toBe(
      '[MÔI TRƯỜNG THỬ NGHIỆM - KHÔNG PHẢI GIAO DỊCH THẬT]',
    );
  });

  it('enforces strict sequential fulfillment transitions and payment preconditions', () => {
    expect(() =>
      assertCanTransitionFulfillment({
        currentOrderStatus: 'PLACED',
        targetOrderStatus: 'CONFIRMED',
        paymentMethod: 'BANK_TRANSFER',
        paymentStatus: 'PAID',
      }),
    ).not.toThrow();

    // Skipping PLACED -> SHIPPING must fail
    expect(() =>
      assertCanTransitionFulfillment({
        currentOrderStatus: 'PLACED',
        targetOrderStatus: 'SHIPPING',
        paymentMethod: 'COD',
        paymentStatus: 'UNPAID',
      }),
    ).toThrow();

    // Unpaid BANK_TRANSFER cannot advance past PLACED
    expect(() =>
      assertCanTransitionFulfillment({
        currentOrderStatus: 'PLACED',
        targetOrderStatus: 'CONFIRMED',
        paymentMethod: 'BANK_TRANSFER',
        paymentStatus: 'PENDING',
      }),
    ).toThrow();

    // COD COMPLETED requires codCollected flag
    expect(() =>
      assertCanTransitionFulfillment({
        currentOrderStatus: 'SHIPPING',
        targetOrderStatus: 'COMPLETED',
        paymentMethod: 'COD',
        paymentStatus: 'UNPAID',
        codCollected: false,
      }),
    ).toThrow();

    expect(() =>
      assertCanTransitionFulfillment({
        currentOrderStatus: 'SHIPPING',
        targetOrderStatus: 'COMPLETED',
        paymentMethod: 'COD',
        paymentStatus: 'UNPAID',
        codCollected: true,
      }),
    ).not.toThrow();
  });

  it('redacts sensitive headers and PII/credential JSON fields in logs', () => {
    const headers = redactHeaders({
      'user-agent': 'vitest',
      'x-order-token': 'secret-order-val',
      'x-chat-token': 'secret-chat-val',
      'x-simulator-key': 'secret-sim-val',
      'x-cron-secret': 'secret-cron-val',
      authorization: 'Bearer secret-jwt',
    });
    expect(headers['user-agent']).toBe('vitest');
    expect(headers['x-order-token']).toBe('[REDACTED]');
    expect(headers['x-chat-token']).toBe('[REDACTED]');
    expect(headers['x-simulator-key']).toBe('[REDACTED]');
    expect(headers['x-cron-secret']).toBe('[REDACTED]');
    expect(headers.authorization).toBe('[REDACTED]');

    const body = redactSensitiveData({
      customerName: 'Nguyễn Minh Thư',
      fullName: 'Hà Thị Bảo',
      recipientName: 'Võ Thị Ngọc Bích',
      password: ['Secret', 'Password', '123'].join(''),
      currentPassword: 'OldPassword123',
      newPassword: 'NewPassword123',
      customerPhone: '0912345678',
      customerEmail: 'thu@example.com',
      addressDetail: '123 Lê Lợi',
      'x-chat-token': 'chat-token-body',
      'x-order-token': 'order-token-body',
      authorization: 'Bearer body-jwt',
      'x-simulator-key': 'sim-key-body',
      nested: { phone: '0355608016' },
      note: 'Giao giờ hành chính',
    }) as Record<string, unknown>;

    expect(body.customerName).toBe('[REDACTED]');
    expect(body.fullName).toBe('[REDACTED]');
    expect(body.recipientName).toBe('[REDACTED]');
    expect(body.password).toBe('[REDACTED]');
    expect(body.currentPassword).toBe('[REDACTED]');
    expect(body.newPassword).toBe('[REDACTED]');
    expect(body.customerPhone).toBe('[REDACTED]');
    expect(body.customerEmail).toBe('[REDACTED]');
    expect(body.addressDetail).toBe('[REDACTED]');
    expect(body['x-chat-token']).toBe('[REDACTED]');
    expect(body['x-order-token']).toBe('[REDACTED]');
    expect(body.authorization).toBe('[REDACTED]');
    expect(body['x-simulator-key']).toBe('[REDACTED]');
    expect((body.nested as Record<string, unknown>).phone).toBe('[REDACTED]');
    expect(body.note).toBe('Giao giờ hành chính');
  });

  it('TC86: withPgTransactionRetry retries PG 40001/40P01/P2034 errors and succeeds', async () => {
    expect(isRetryablePgError({ code: '40001' })).toBe(true);
    expect(isRetryablePgError({ code: '40P01' })).toBe(true);
    expect(
      isRetryablePgError(
        new Prisma.PrismaClientKnownRequestError('write conflict', {
          code: 'P2034',
          clientVersion: '6.0.0',
        }),
      ),
    ).toBe(true);
    expect(isRetryablePgError(new AppError(400, 'VALIDATION_ERROR', 'bad input'))).toBe(false);

    let attempts = 0;
    const mockPrisma = {
      $transaction: vi.fn(async (fn: (tx: Prisma.TransactionClient) => Promise<string>) => {
        attempts += 1;
        if (attempts === 1) {
          throw Object.assign(new Error('could not serialize access'), { code: '40001' });
        }
        if (attempts === 2) {
          throw Object.assign(new Error('deadlock detected'), { code: '40P01' });
        }
        return fn({} as Prisma.TransactionClient);
      }),
    } as unknown as PrismaClient;

    const result = await withPgTransactionRetry(mockPrisma, async () => 'COMMITTED_OK', 3);
    expect(result).toBe('COMMITTED_OK');
    expect(attempts).toBe(3);

    // Non-retryable error must fail immediately without retries
    let failAttempts = 0;
    const mockFailPrisma = {
      $transaction: vi.fn(async () => {
        failAttempts += 1;
        throw new AppError(409, 'OUT_OF_STOCK', 'Hết hàng');
      }),
    } as unknown as PrismaClient;

    await expect(
      withPgTransactionRetry(mockFailPrisma, async () => 'NEVER', 3),
    ).rejects.toThrow('Hết hàng');
    expect(failAttempts).toBe(1);
  });

  it('generates 64-char hex order tokens and LMN/PAY codes cleanly', () => {
    const pair = generateOrderAccessToken();
    expect(pair.rawToken).toMatch(/^[0-9a-f]{64}$/);
    expect(pair.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(pair.rawToken).not.toBe(pair.tokenHash);

    expect(generateOrderCode(new Date('2026-12-13T10:00:00Z'))).toMatch(
      /^LMN-20261213-[A-Z0-9]{6}$/,
    );
    expect(generatePaymentCode(new Date('2026-12-13T10:00:00Z'))).toMatch(
      /^PAY-20261213-[A-Z0-9]{6}$/,
    );

    expect(timingSafeEqualSecret('abc123', 'abc123')).toBe(true);
    expect(timingSafeEqualSecret('abc123', 'abc124')).toBe(false);
  });
});
