import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedDatabase } from '../../prisma/seed';
import type { createApp } from '../../src/app';
import { resetEnvCache } from '../../src/config/env';
import type { advanceOrderStatus as advanceOrderStatusFn } from '../../src/modules/orders/order-status.service';
import { assertIsolatedTestDatabase } from '../setup';

const HAS_TEST_DB = Boolean(process.env.DATABASE_URL_TEST);
const FORCE_INTEGRATION = process.env.RUN_INTEGRATION_TESTS === 'true';

describe.skipIf(!HAS_TEST_DB && !FORCE_INTEGRATION)(
  'PostgreSQL Integration: Seed, Concurrency, Idempotency, Sandbox Payment & Expiration (TC30-TC51)',
  () => {
    let testPrisma: PrismaClient;
    let app: ReturnType<typeof createApp>;
    let advanceOrderStatus: typeof advanceOrderStatusFn;
    let simHeaderKey: string;
    let cronHeaderKey: string;

    beforeAll(async () => {
      const testDbUrl = assertIsolatedTestDatabase();
      process.env.DATABASE_URL = testDbUrl;
      process.env.DIRECT_URL = testDbUrl;
      simHeaderKey = process.env.SIMULATOR_API_KEY ?? 'test-sim-key';
      cronHeaderKey = process.env.CRON_SECRET ?? 'test-cron-sec';
      resetEnvCache();

      // Dynamically import app after DATABASE_URL is bound to DATABASE_URL_TEST
      const appMod = await import('../../src/app');
      const statusMod = await import('../../src/modules/orders/order-status.service');
      advanceOrderStatus = statusMod.advanceOrderStatus;

      testPrisma = new PrismaClient({
        datasources: { db: { url: testDbUrl } },
      });
      await testPrisma.$connect();
      app = appMod.createApp();

      // Clean transactional tables while leaving schema intact
      await testPrisma.$executeRawUnsafe(`
        TRUNCATE TABLE
          idempotency_records,
          inventory_reservations,
          payment_attempts,
          order_items,
          orders,
          contact_messages,
          newsletter_subscriptions
        RESTART IDENTITY CASCADE;
      `);

      await seedDatabase(testPrisma);
    });

    afterAll(async () => {
      if (testPrisma) {
        await testPrisma.$disconnect();
      }
    });

    it('TC51: idempotent seed produces >= 6 categories, >= 28 products, 4 blog posts across 3 consecutive runs', async () => {
      const run1 = await seedDatabase(testPrisma);
      const run2 = await seedDatabase(testPrisma);
      const run3 = await seedDatabase(testPrisma);

      expect(run1.categoriesCount).toBeGreaterThanOrEqual(6);
      expect(run1.productsCount).toBeGreaterThanOrEqual(28);
      expect(run1.blogPostsCount).toBe(4);
      expect(run2).toEqual(run1);
      expect(run3).toEqual(run1);
    });

    it('Catalog & content APIs: GET /api/health, /categories, /products, /products/:slug, /blog, /contact, /newsletter', async () => {
      const health = await request(app).get('/api/health');
      expect(health.status).toBe(200);
      expect(health.body.db).toBe('up');

      const cats = await request(app).get('/api/categories');
      expect(cats.status).toBe(200);
      expect(cats.body.items.length).toBeGreaterThanOrEqual(6);

      const prods = await request(app).get('/api/products?category=son-moi&pageSize=12');
      expect(prods.status).toBe(200);
      expect(prods.body.total).toBe(5);

      const detail = await request(app).get('/api/products/son-kem-li-peach-butter-matte');
      expect(detail.status).toBe(200);
      expect(detail.body.product.stockQuantity).toBeNull();
      expect(detail.body.variants).toHaveLength(3);

      const contact = await request(app).post('/api/contact').send({
        fullName: 'Hà Thị Bảo',
        contactInfo: '0355608016',
        subject: 'Kiểm thử liên hệ',
        message: 'Nội dung kiểm thử tích hợp form liên hệ LEMONADE.',
      });
      expect(contact.status).toBe(201);
      expect(contact.body.status).toBe('NEW');

      const sub1 = await request(app)
        .post('/api/newsletter')
        .send({ email: 'Tester.Nhom4@example.com' });
      expect(sub1.status).toBe(201);
      expect(sub1.body.status).toBe('subscribed');

      const sub2 = await request(app)
        .post('/api/newsletter')
        .send({ email: 'tester.nhom4@example.com' });
      expect(sub2.status).toBe(201);
      expect(sub2.body.status).toBe('already_subscribed');
    });

    it('TC37, TC38, TC39: blocks duplicate-line bypass, cross-product variant tampering, and stale agreedTotal', async () => {
      const p1 = await testPrisma.product.findFirstOrThrow({
        where: { slug: 'son-kem-li-peach-butter-matte' },
        include: { variants: true },
      });
      const p2 = await testPrisma.product.findFirstOrThrow({
        where: { slug: 'phan-nuoc-cushion-matte-glow' },
        include: { variants: true },
      });
      const simpleProd = await testPrisma.product.findFirstOrThrow({
        where: { slug: 'son-bong-cang-mong-butter-gloss' },
      });

      // TC38: cross-product variant tampering
      const crossRes = await request(app)
        .post('/api/orders')
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          mode: 'cart',
          customerName: 'Nguyễn Minh Thư',
          customerPhone: '0912345678',
          province: 'TP. Hồ Chí Minh',
          addressDetail: '123 Lê Lợi, Quận 1',
          paymentMethod: 'COD',
          items: [
            {
              productId: p1.id,
              variantId: p2.variants[0]!.id,
              quantity: 1,
            },
          ],
        });
      expect(crossRes.status).toBe(400);
      expect(crossRes.body.error.code).toBe('INVALID_VARIANT');

      // TC39: stale agreedTotal
      const priceRes = await request(app)
        .post('/api/orders')
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          mode: 'buy-now',
          customerName: 'Nguyễn Minh Thư',
          customerPhone: '0912345678',
          province: 'TP. Hồ Chí Minh',
          addressDetail: '123 Lê Lợi, Quận 1',
          paymentMethod: 'COD',
          items: [{ productId: simpleProd.id, variantId: null, quantity: 1 }],
          agreedTotal: 100000,
        });
      expect(priceRes.status).toBe(409);
      expect(priceRes.body.error.code).toBe('PRICE_CHANGED');
      expect(priceRes.body.error.details.pricing.totalAmount).toBe(simpleProd.price + 30000);

      // TC37: split duplicate lines when stock = 3 (2 + 2 = 4 > 3)
      await testPrisma.product.update({
        where: { id: simpleProd.id },
        data: { stockQuantity: 3 },
      });

      const dupLineRes = await request(app)
        .post('/api/orders')
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          mode: 'cart',
          customerName: 'Nguyễn Minh Thư',
          customerPhone: '0912345678',
          province: 'TP. Hồ Chí Minh',
          addressDetail: '123 Lê Lợi, Quận 1',
          paymentMethod: 'COD',
          items: [
            { productId: simpleProd.id, variantId: null, quantity: 2 },
            { productId: simpleProd.id, variantId: null, quantity: 2 },
          ],
        });
      expect(dupLineRes.status).toBe(409);
      expect(dupLineRes.body.error.code).toBe('OUT_OF_STOCK');

      // Restore stock
      await testPrisma.product.update({
        where: { id: simpleProd.id },
        data: { stockQuantity: 35 },
      });
    });

    it('TC36: concurrent checkouts on stock=1 allow strictly 1 winner and reject loser with 409 OUT_OF_STOCK', async () => {
      const prod = await testPrisma.product.findFirstOrThrow({
        where: { slug: 'sap-bat-sang-butter-highlighter-balm' },
      });
      await testPrisma.product.update({
        where: { id: prod.id },
        data: { stockQuantity: 1 },
      });

      const makeBody = () => ({
        mode: 'buy-now',
        customerName: 'Võ Thị Ngọc Bích',
        customerPhone: '0987654321',
        province: 'Hà Nội',
        addressDetail: '45 Tràng Tiền, Hoàn Kiếm',
        paymentMethod: 'COD',
        items: [{ productId: prod.id, variantId: null, quantity: 1 }],
      });

      const [resA, resB] = await Promise.all([
        request(app)
          .post('/api/orders')
          .set('Idempotency-Key', crypto.randomUUID())
          .send(makeBody()),
        request(app)
          .post('/api/orders')
          .set('Idempotency-Key', crypto.randomUUID())
          .send(makeBody()),
      ]);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);

      const updated = await testPrisma.product.findUniqueOrThrow({ where: { id: prod.id } });
      expect(updated.stockQuantity).toBe(0);

      // Restore stock for subsequent tests
      await testPrisma.product.update({
        where: { id: prod.id },
        data: { stockQuantity: 22 },
      });
    });

    it('TC40-TC42: idempotency replay returns cached 201 once, mismatch returns 422 IDEMPOTENCY_KEY_CONFLICT', async () => {
      const prod = await testPrisma.product.findFirstOrThrow({
        where: { slug: 'phan-phu-kiem-dau-silk-powder' },
      });
      const initialStock = prod.stockQuantity!;
      const idemKey = crypto.randomUUID();
      const payload = {
        mode: 'cart',
        customerName: 'Phạm Thị Mỹ Lệ',
        customerPhone: '+84 912-345.678',
        province: 'Đà Nẵng',
        addressDetail: '88 Nguyễn Văn Linh, Hải Châu',
        paymentMethod: 'BANK_TRANSFER',
        items: [{ productId: prod.id, variantId: null, quantity: 1 }],
      };

      const first = await request(app)
        .post('/api/orders')
        .set('Idempotency-Key', idemKey)
        .send(payload);
      expect(first.status).toBe(201);

      const second = await request(app)
        .post('/api/orders')
        .set('Idempotency-Key', idemKey)
        .send(payload);
      expect(second.status).toBe(201);
      expect(second.body.order.orderCode).toBe(first.body.order.orderCode);

      // Stock deducted strictly once
      const afterStock = await testPrisma.product.findUniqueOrThrow({ where: { id: prod.id } });
      expect(afterStock.stockQuantity).toBe(initialStock - 1);

      // Mismatch payload with same Idempotency-Key -> 422
      const conflict = await request(app)
        .post('/api/orders')
        .set('Idempotency-Key', idemKey)
        .send({
          ...payload,
          items: [{ productId: prod.id, variantId: null, quantity: 2 }],
        });
      expect(conflict.status).toBe(422);
      expect(conflict.body.error.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
    });

    it('TC43-TC48, TC30 & BR-STATUS-06/07: simulator verify, amount mismatch, expiration race, retry, double cancel & fulfillment CLI', async () => {
      const prod = await testPrisma.product.findFirstOrThrow({
        where: { slug: 'mascara-chuot-mi-cong-curl-fix' },
      });
      await testPrisma.product.update({
        where: { id: prod.id },
        data: { stockQuantity: 10 },
      });

      // 1. Create BANK_TRANSFER order
      const createRes = await request(app)
        .post('/api/orders')
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          mode: 'buy-now',
          customerName: 'Trần Đoàn Thục Quyên',
          customerPhone: '0355608016',
          province: 'TP. Hồ Chí Minh',
          addressDetail: '20 Nguyễn Huệ, Quận 1',
          paymentMethod: 'BANK_TRANSFER',
          items: [{ productId: prod.id, variantId: null, quantity: 2 }],
        });
      expect(createRes.status).toBe(201);
      const { order, paymentAttempt, orderAccessToken } = createRes.body;

      // 2. TC44: Amount mismatch commits FAILED + returns 400
      const mismatchRes = await request(app)
        .post('/api/sandbox/payments/simulate')
        .set('X-Simulator-Key', simHeaderKey)
        .send({
          orderCode: order.orderCode,
          paymentCode: paymentAttempt.paymentCode,
          transactionId: `SBX-MISMATCH-${Date.now()}`,
          amount: 1000,
          outcome: 'SUCCESS',
        });
      expect(mismatchRes.status).toBe(400);
      expect(mismatchRes.body.error.code).toBe('AMOUNT_MISMATCH');

      // Verify persisted FAILED state on GET /api/orders/:orderCode
      const readAfterMismatch = await request(app)
        .get(`/api/orders/${order.orderCode}`)
        .set('X-Order-Token', orderAccessToken);
      expect(readAfterMismatch.status).toBe(200);
      expect(readAfterMismatch.body.order.paymentStatus).toBe('FAILED');

      // 3. Retry payment within 15m -> creates Attempt #2
      const retryRes = await request(app)
        .post(`/api/orders/${order.orderCode}/payments/retry`)
        .set('X-Order-Token', orderAccessToken)
        .send({});
      expect(retryRes.status).toBe(201);
      expect(retryRes.body.paymentAttempt.attemptNumber).toBe(2);
      const attempt2 = retryRes.body.paymentAttempt;

      // 4. TC45: Force Attempt #2 expires_at into the past and verify race -> 409 PAYMENT_EXPIRED + stock restored once
      await testPrisma.paymentAttempt.update({
        where: { paymentCode: attempt2.paymentCode },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });

      const expiredVerify = await request(app)
        .post('/api/sandbox/payments/simulate')
        .set('X-Simulator-Key', simHeaderKey)
        .send({
          orderCode: order.orderCode,
          paymentCode: attempt2.paymentCode,
          transactionId: `SBX-EXP-${Date.now()}`,
          amount: order.totalAmount,
          outcome: 'SUCCESS',
        });
      expect(expiredVerify.status).toBe(409);
      expect(expiredVerify.body.error.code).toBe('PAYMENT_EXPIRED');

      const stockAfterExpire = await testPrisma.product.findUniqueOrThrow({
        where: { id: prod.id },
      });
      expect(stockAfterExpire.stockQuantity).toBe(10);

      // 5. TC46: Retry after EXPIRED re-acquires stock & creates Attempt #3, then verify SUCCESS
      const retryAfterExpire = await request(app)
        .post(`/api/orders/${order.orderCode}/payments/retry`)
        .set('X-Order-Token', orderAccessToken)
        .send({});
      expect(retryAfterExpire.status).toBe(201);
      const attempt3 = retryAfterExpire.body.paymentAttempt;
      expect(attempt3.attemptNumber).toBe(3);

      const txId3 = `SBX-OK-${Date.now()}`;
      const successRes = await request(app)
        .post('/api/sandbox/payments/simulate')
        .set('X-Simulator-Key', simHeaderKey)
        .send({
          orderCode: order.orderCode,
          paymentCode: attempt3.paymentCode,
          transactionId: txId3,
          amount: order.totalAmount,
          outcome: 'SUCCESS',
        });
      expect(successRes.status).toBe(200);
      expect(successRes.body.order.paymentStatus).toBe('PAID');
      expect(successRes.body.order.orderStatus).toBe('PLACED');

      // TC43: Replay same transactionId or already PAID -> 409 ALREADY_PAID
      const replayVerify = await request(app)
        .post('/api/sandbox/payments/simulate')
        .set('X-Simulator-Key', simHeaderKey)
        .send({
          orderCode: order.orderCode,
          paymentCode: attempt3.paymentCode,
          transactionId: txId3,
          amount: order.totalAmount,
          outcome: 'SUCCESS',
        });
      expect(replayVerify.status).toBe(409);
      expect(replayVerify.body.error.code).toBe('ALREADY_PAID');

      // TC48: Paid order cannot be cancelled by customer
      const cancelPaid = await request(app)
        .post(`/api/orders/${order.orderCode}/cancel`)
        .set('X-Order-Token', orderAccessToken)
        .send({});
      expect(cancelPaid.status).toBe(409);

      // TC30: /track returns masked PII + fresh token
      const trackRes = await request(app).post('/api/orders/track').send({
        orderCode: order.orderCode,
        phone: '+84 355-608.016',
      });
      expect(trackRes.status).toBe(200);
      expect(trackRes.body.orderSummary.phoneMasked).toBe('035****016');
      expect(trackRes.body.orderAccessToken).toMatch(/^[0-9a-f]{64}$/);

      // BR-STATUS-06: Advance fulfillment PLACED -> CONFIRMED -> PROCESSING -> SHIPPING -> COMPLETED
      await advanceOrderStatus(testPrisma, {
        orderCode: order.orderCode,
        targetStatus: 'CONFIRMED',
      });
      await advanceOrderStatus(testPrisma, {
        orderCode: order.orderCode,
        targetStatus: 'PROCESSING',
      });
      await advanceOrderStatus(testPrisma, {
        orderCode: order.orderCode,
        targetStatus: 'SHIPPING',
      });
      const completed = await advanceOrderStatus(testPrisma, {
        orderCode: order.orderCode,
        targetStatus: 'COMPLETED',
      });
      expect(completed.orderStatus).toBe('COMPLETED');

      // 6. TC48: Double cancel on COD order restores stock strictly once
      const stockBeforeCod = (
        await testPrisma.product.findUniqueOrThrow({ where: { id: prod.id } })
      ).stockQuantity!;

      const codCreate = await request(app)
        .post('/api/orders')
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          mode: 'cart',
          customerName: 'La Thanh Thảo',
          customerPhone: '0909123456',
          province: 'Cần Thơ',
          addressDetail: '10 Hòa Bình, Ninh Kiều',
          paymentMethod: 'COD',
          items: [{ productId: prod.id, variantId: null, quantity: 2 }],
        });
      expect(codCreate.status).toBe(201);

      const cancel1 = await request(app)
        .post(`/api/orders/${codCreate.body.order.orderCode}/cancel`)
        .set('X-Order-Token', codCreate.body.orderAccessToken)
        .send({ reason: 'Đổi ý' });
      expect(cancel1.status).toBe(200);
      expect(cancel1.body.releasedReservationsCount).toBe(1);

      const cancel2 = await request(app)
        .post(`/api/orders/${codCreate.body.order.orderCode}/cancel`)
        .set('X-Order-Token', codCreate.body.orderAccessToken)
        .send({});
      expect(cancel2.status).toBe(409);
      expect(cancel2.body.error.code).toBe('ALREADY_CANCELLED');

      const stockAfterDoubleCancel = (
        await testPrisma.product.findUniqueOrThrow({ where: { id: prod.id } })
      ).stockQuantity!;
      expect(stockAfterDoubleCancel).toBe(stockBeforeCod);

      // Internal cron cleanup endpoint responds 200 with valid X-Cron-Secret
      const cronRes = await request(app)
        .post('/api/internal/jobs/expire-payments')
        .set('X-Cron-Secret', cronHeaderKey);
      expect(cronRes.status).toBe(200);
      expect(cronRes.body).toHaveProperty('executedAt');
    });
  },
);
