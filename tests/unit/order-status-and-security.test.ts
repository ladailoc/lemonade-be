import { describe, expect, it } from 'vitest';
import { getPublicSiteConfig, SITE_CONFIG } from '../../src/config/site-config';
import {
  generateOrderAccessToken,
  generateOrderCode,
  generatePaymentCode,
  timingSafeEqualSecret,
} from '../../src/lib/crypto';
import {
  redactHeaders,
  redactSensitiveData,
} from '../../src/middleware/request-logger';
import { assertCanTransitionFulfillment } from '../../src/modules/orders/order-status.service';

describe('Site config, fulfillment state guards, crypto & log redaction', () => {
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

  it('redacts sensitive headers and PII JSON fields in logs', () => {
    const headers = redactHeaders({
      'user-agent': 'vitest',
      'x-order-token': 'secret-order-val',
      'x-simulator-key': 'secret-sim-val',
      'x-cron-secret': 'secret-cron-val',
    });
    expect(headers['user-agent']).toBe('vitest');
    expect(headers['x-order-token']).toBe('[REDACTED]');
    expect(headers['x-simulator-key']).toBe('[REDACTED]');
    expect(headers['x-cron-secret']).toBe('[REDACTED]');

    const body = redactSensitiveData({
      customerName: 'Nguyễn Minh Thư',
      customerPhone: '0912345678',
      customerEmail: 'thu@example.com',
      addressDetail: '123 Lê Lợi',
      nested: { phone: '0355608016' },
    }) as Record<string, unknown>;

    expect(body.customerName).toBe('Nguyễn Minh Thư');
    expect(body.customerPhone).toBe('[REDACTED]');
    expect(body.customerEmail).toBe('[REDACTED]');
    expect(body.addressDetail).toBe('[REDACTED]');
    expect((body.nested as Record<string, unknown>).phone).toBe('[REDACTED]');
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
