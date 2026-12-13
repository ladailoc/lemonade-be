import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';

describe('API middleware, security headers & input validation contracts', () => {
  const app = createApp();

  it('GET /api/site-config returns authoritative Nhóm 4 config', async () => {
    const res = await request(app).get('/api/site-config');
    expect(res.status).toBe(200);
    expect(res.body.brandName).toBe('LEMONADE.');
    expect(res.body.groupInfo.groupName).toBe('Nhóm 4');
    expect(res.body.groupInfo.members).toHaveLength(11);
    expect(res.body.shipping.standardFee).toBe(30000);
    expect(res.body.shipping.freeShipThreshold).toBe(500000);
  });

  it('rejects ?token= query param on order endpoints with 401 TOKEN_IN_QUERY_FORBIDDEN (TC49)', async () => {
    const res = await request(app).get('/api/orders/LMN-20261213-ABCDEF?token=leaked');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('TOKEN_IN_QUERY_FORBIDDEN');
    expect(res.headers['cache-control']).toContain('no-store');
  });

  it('rejects missing X-Order-Token on GET /api/orders/:orderCode', async () => {
    const res = await request(app).get('/api/orders/LMN-20261213-ABCDEF');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('MISSING_ORDER_TOKEN');
  });

  it('requires valid UUID v4 Idempotency-Key on POST /api/orders', async () => {
    const resMissing = await request(app).post('/api/orders').send({});
    expect(resMissing.status).toBe(400);
    expect(resMissing.body.error.code).toBe('MISSING_IDEMPOTENCY_KEY');

    const resInvalid = await request(app)
      .post('/api/orders')
      .set('Idempotency-Key', 'not-a-uuid')
      .send({});
    expect(resInvalid.status).toBe(400);
    expect(resInvalid.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('blocks Sandbox Simulator calls lacking valid X-Simulator-Key even with X-Order-Token (TC50)', async () => {
    const resNoKey = await request(app)
      .post('/api/sandbox/payments/simulate')
      .set('X-Order-Token', 'a'.repeat(64))
      .send({
        orderCode: 'LMN-20261213-ABCDEF',
        paymentCode: 'PAY-20261213-ABCDEF',
        transactionId: 'SBX-TX-0001',
        amount: 329000,
        outcome: 'SUCCESS',
      });
    expect(resNoKey.status).toBe(401);
    expect(resNoKey.body.error.code).toBe('MISSING_SIMULATOR_KEY');

    const resBadKey = await request(app)
      .post('/api/sandbox/payments/simulate')
      .set('X-Simulator-Key', 'wrong-key')
      .send({});
    expect(resBadKey.status).toBe(403);
    expect(resBadKey.body.error.code).toBe('INVALID_SIMULATOR_KEY');
  });

  it('protects /api/internal/jobs/expire-payments with X-Cron-Secret', async () => {
    const resMissing = await request(app).post('/api/internal/jobs/expire-payments');
    expect(resMissing.status).toBe(401);
    expect(resMissing.body.error.code).toBe('MISSING_CRON_SECRET');

    const resInvalid = await request(app)
      .post('/api/internal/jobs/expire-payments')
      .set('X-Cron-Secret', 'wrong-secret');
    expect(resInvalid.status).toBe(403);
    expect(resInvalid.body.error.code).toBe('INVALID_CRON_SECRET');
  });

  it('rejects payloads larger than 100KB with 413 PAYLOAD_TOO_LARGE', async () => {
    const hugeNote = 'x'.repeat(110 * 1024);
    const res = await request(app)
      .post('/api/contact')
      .send({
        fullName: 'Tester',
        contactInfo: 'tester@example.com',
        subject: 'Payload test',
        message: hugeNote,
      });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('validates pagination bounds (pageSize <= 48) and price bounds on GET /api/products', async () => {
    const resPageSize = await request(app).get('/api/products?pageSize=49');
    expect(resPageSize.status).toBe(400);
    expect(resPageSize.body.error.code).toBe('VALIDATION_ERROR');

    const resPriceRange = await request(app).get(
      '/api/products?minPrice=500000&maxPrice=100000',
    );
    expect(resPriceRange.status).toBe(400);
    expect(resPriceRange.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('validates /api/orders/track-by-phone and /api/orders/history-summary inputs', async () => {
    const resInvalidPhone = await request(app)
      .post('/api/orders/track-by-phone')
      .send({ phone: '123' });
    expect(resInvalidPhone.status).toBe(400);
    expect(resInvalidPhone.body.error.code).toBe('VALIDATION_ERROR');

    const resTooManyCodes = await request(app)
      .post('/api/orders/history-summary')
      .send({
        orderCodes: Array.from({ length: 21 }, (_, idx) => `LMN-20261213-0000${String(idx).padStart(2, '0')}`),
      });
    expect(resTooManyCodes.status).toBe(400);
    expect(resTooManyCodes.body.error.code).toBe('VALIDATION_ERROR');

    const resTrackShortCode = await request(app)
      .post('/api/orders/track')
      .send({ orderCode: '123' });
    expect(resTrackShortCode.status).toBe(400);
    expect(resTrackShortCode.body.error.code).toBe('VALIDATION_ERROR');
  });
});
