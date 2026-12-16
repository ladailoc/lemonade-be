import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { seedDatabase } from '../../prisma/seed';

const testDbUrl = process.env.DATABASE_URL_TEST || process.env.DATABASE_URL;

describe.skipIf(!testDbUrl)(
  'V4.1 Phase 7 & 8 Integration: Coupons, Reorder Preview & Order Timeline',
  () => {
    let prisma: PrismaClient;
    let app: Express;

    let activeProductId: string;
    let inactiveProductId: string;
    let customerToken: string;
    let otherCustomerToken: string;
    let secondCustomerId: string;

    beforeAll(async () => {
      process.env.DATABASE_URL = testDbUrl;
      const { resetEnvCache } = await import('../../src/config/env');
      resetEnvCache();

      const { PrismaClient: PrismaClientCtor } = await import('@prisma/client');
      const appMod = await import('../../src/app');

      prisma = new PrismaClientCtor({ datasources: { db: { url: testDbUrl } } });
      await prisma.$connect();
      app = appMod.createApp();

      await seedDatabase(prisma);

      const activeProd = await prisma.product.findFirstOrThrow({
        where: { isActive: true, hasVariants: false },
        orderBy: { price: 'asc' },
      });
      activeProductId = activeProd.id;
      await prisma.product.update({
        where: { id: activeProductId },
        data: { stockQuantity: 50, price: 250000 },
      });

      const inact = await prisma.product.findFirstOrThrow({
        where: { isActive: true, hasVariants: false, id: { not: activeProductId } },
      });
      inactiveProductId = inact.id;
      await prisma.product.update({
        where: { id: inactiveProductId },
        data: { stockQuantity: 25, price: 220000 },
      });

      const passwordHash = await bcrypt.hash('TestPass@123', 10);
      const userA = await prisma.user.upsert({
        where: { email: 'v41-p7a@lemonade.local' },
        update: { passwordHash, isActive: true },
        create: {
          email: 'v41-p7a@lemonade.local',
          passwordHash,
          fullName: 'Voucher Tester A',
          phoneNormalized: '0911223344',
          role: 'CUSTOMER',
        },
      });
      secondCustomerId = userA.id;

      await prisma.user.upsert({
        where: { email: 'v41-p7b@lemonade.local' },
        update: { passwordHash, isActive: true },
        create: {
          email: 'v41-p7b@lemonade.local',
          passwordHash,
          fullName: 'Voucher Tester B',
          phoneNormalized: '0911223355',
          role: 'CUSTOMER',
        },
      });

      const loginA = await request(app)
        .post('/api/auth/login')
        .send({ email: 'v41-p7a@lemonade.local', password: 'TestPass@123' });
      customerToken = loginA.body.accessToken;

      const loginB = await request(app)
        .post('/api/auth/login')
        .send({ email: 'v41-p7b@lemonade.local', password: 'TestPass@123' });
      otherCustomerToken = loginB.body.accessToken;
    });

    afterAll(async () => {
      if (inactiveProductId) {
        await prisma.product.update({
          where: { id: inactiveProductId },
          data: { isActive: true, stockQuantity: 25 },
        });
      }
      await prisma.$disconnect();
    });

    it('TC70-TC75, TC81: public vouchers, validate rules, guest block on memberOnly & freeship guard', async () => {
      const pubRes = await request(app).get('/api/coupons/public');
      expect(pubRes.status).toBe(200);
      const codes = pubRes.body.items.map((c: { code: string }) => c.code);
      expect(codes).toContain('GLOW50K');
      expect(codes).toContain('FREESHIP30');
      expect(codes).toContain('WELCOME10');

      // TC81: Guest blocked on memberOnly/firstOrderOnly
      const guestBlock = await request(app)
        .post('/api/coupons/validate')
        .send({ code: 'WELCOME10', subtotal: 300000 });
      expect(guestBlock.status).toBe(401);
      expect(guestBlock.body.error.code).toBe('COUPON_REQUIRES_LOGIN');

      // TC73: Below minOrderAmount
      const minOrderFail = await request(app)
        .post('/api/coupons/validate')
        .send({ code: 'GLOW50K', subtotal: 200000 });
      expect(minOrderFail.status).toBe(400);
      expect(minOrderFail.body.error.code).toBe('COUPON_MIN_ORDER_NOT_MET');

      // TC75: SHIPPING coupon rejected when subtotal already meets freeship threshold (500,000)
      const freeshipGuard = await request(app)
        .post('/api/coupons/validate')
        .send({ code: 'FREESHIP30', subtotal: 550000 });
      expect(freeshipGuard.status).toBe(400);
      expect(freeshipGuard.body.error.code).toBe('COUPON_SHIPPING_ALREADY_FREE');

      // Valid SHIPPING coupon preview when subtotal < 500,000
      const shipOk = await request(app)
        .post('/api/coupons/validate')
        .send({ code: 'FREESHIP30', subtotal: 250000 });
      expect(shipOk.status).toBe(200);
      expect(shipOk.body.pricingPreview).toMatchObject({
        subtotal: 250000,
        productDiscountAmount: 0,
        baseShippingFee: 30000,
        shippingDiscountAmount: 30000,
        finalShippingFee: 0,
        totalAmount: 250000,
      });

      // TC71: Expired coupon rejected
      const now = new Date();
      await prisma.coupon.upsert({
        where: { code: 'EXPIRED_TEST' },
        update: {
          isActive: true,
          startsAt: new Date(now.getTime() - 7200_000),
          expiresAt: new Date(now.getTime() - 3600_000),
        },
        create: {
          code: 'EXPIRED_TEST',
          name: 'Expired Test',
          discountType: 'FIXED',
          discountValue: 10000,
          minOrderAmount: 0,
          usageLimit: 10,
          isPublic: false,
          isActive: true,
          startsAt: new Date(now.getTime() - 7200_000),
          expiresAt: new Date(now.getTime() - 3600_000),
        },
      });
      const expRes = await request(app)
        .post('/api/coupons/validate')
        .send({ code: 'EXPIRED_TEST', subtotal: 250000 });
      expect(expRes.status).toBe(400);
      expect(expRes.body.error.code).toBe('COUPON_EXPIRED');
    });

    it('TC76-TC80: concurrent last voucher claim allows 1 winner, firstOrderOnly concurrency & retry exclusion, cancel restores once', async () => {
      const now = new Date();
      const singleCode = `ONELEFT_${Date.now()}`;
      await prisma.coupon.create({
        data: {
          code: singleCode,
          name: 'Single Slot Coupon',
          discountType: 'FIXED',
          discountValue: 40000,
          minOrderAmount: 100000,
          usageLimit: 1,
          perUserLimit: 1,
          isPublic: false,
          memberOnly: false,
          firstOrderOnly: false,
          isActive: true,
          startsAt: new Date(now.getTime() - 60_000),
          expiresAt: new Date(now.getTime() + 3600_000),
        },
      });

      const makeOrderPayload = (phone: string) => ({
        mode: 'cart',
        customerName: 'Nguyen Thi Hoa',
        customerPhone: phone,
        province: 'TP. Hồ Chí Minh',
        addressDetail: '123 Duong Le Loi, Quan 1',
        paymentMethod: 'COD',
        couponCode: singleCode,
        items: [{ productId: activeProductId, variantId: null, quantity: 1 }],
        agreedSubtotal: 250000,
        agreedTotal: 240000,
      });

      const [r1, r2] = await Promise.all([
        request(app)
          .post('/api/orders')
          .set('Idempotency-Key', `11111111-1111-4111-8111-${Date.now().toString().slice(-12)}`)
          .send(makeOrderPayload('0912000111')),
        request(app)
          .post('/api/orders')
          .set('Idempotency-Key', `22222222-2222-4222-8222-${Date.now().toString().slice(-12)}`)
          .send(makeOrderPayload('0912000222')),
      ]);

      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([201, 409]);
      const winner = r1.status === 201 ? r1 : r2;
      const loser = r1.status === 409 ? r1 : r2;
      expect(loser.body.error.code).toBe('COUPON_EXHAUSTED');

      // TC77: Canceling winner releases coupon slot back to 0 once
      const winnerCode = winner.body.order.orderCode;
      const winnerToken = winner.body.orderAccessToken;
      const cancel1 = await request(app)
        .post(`/api/orders/${winnerCode}/cancel`)
        .set('X-Order-Token', winnerToken)
        .send({});
      expect(cancel1.status).toBe(200);

      const couponAfterCancel = await prisma.coupon.findUniqueOrThrow({
        where: { code: singleCode },
      });
      expect(couponAfterCancel.usedCount).toBe(0);

      // TC80: firstOrderOnly concurrent race + retry exclusion on fresh user
      await prisma.order.deleteMany({ where: { userId: secondCustomerId } });

      const firstOrderPayload = {
        mode: 'cart',
        customerName: 'Voucher Tester A',
        customerPhone: '0911223344',
        province: 'Hà Nội',
        addressDetail: '45 Pho Hue, Hai Ba Trung',
        paymentMethod: 'BANK_TRANSFER',
        couponCode: 'WELCOME10',
        items: [{ productId: activeProductId, variantId: null, quantity: 1 }],
        agreedSubtotal: 250000,
        agreedTotal: 255000, // 250k - 25k + 30k
      };

      const [fo1, fo2] = await Promise.all([
        request(app)
          .post('/api/orders')
          .set('Authorization', `Bearer ${customerToken}`)
          .set('Idempotency-Key', `33333333-3333-4333-8333-${Date.now().toString().slice(-12)}`)
          .send(firstOrderPayload),
        request(app)
          .post('/api/orders')
          .set('Authorization', `Bearer ${customerToken}`)
          .set('Idempotency-Key', `44444444-4444-4444-8444-${Date.now().toString().slice(-12)}`)
          .send(firstOrderPayload),
      ]);

      expect([fo1.status, fo2.status].sort()).toEqual([201, 409]);
      const foWinner = fo1.status === 201 ? fo1 : fo2;
      const foOrderCode = foWinner.body.order.orderCode;
      const foPaymentCode = foWinner.body.paymentAttempt.paymentCode;

      // Fail attempt so order becomes retryable, then expire reservation -> retry must NOT block itself on firstOrderOnly!
      await request(app)
        .post('/api/sandbox/payments/simulate')
        .set('X-Simulator-Key', process.env.SIMULATOR_API_KEY || 'local-dev-sim-key-change-me')
        .send({
          orderCode: foOrderCode,
          paymentCode: foPaymentCode,
          transactionId: `TXN-FAIL-${Date.now()}`,
          amount: 255000,
          outcome: 'EXPIRE',
        });

      const retryRes = await request(app)
        .post(`/api/orders/${foOrderCode}/payments/retry`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({});
      expect(retryRes.status).toBe(201);
      expect(retryRes.body.paymentAttempt.attemptNumber).toBe(2);
    });

    it('TC106-TC113, TC114, TC120: reorder-preview uses live prices, filters inactive/out-of-stock, isolates access, and returns OrderTimeline', async () => {
      const createRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .set('Idempotency-Key', `55555555-5555-4555-8555-${Date.now().toString().slice(-12)}`)
        .send({
          mode: 'cart',
          customerName: 'Voucher Tester A',
          customerPhone: '0911223344',
          province: 'TP. Hồ Chí Minh',
          addressDetail: '99 Nguyen Hue, Quan 1',
          paymentMethod: 'COD',
          items: [
            { productId: activeProductId, variantId: null, quantity: 2 },
            { productId: inactiveProductId, variantId: null, quantity: 1 },
          ],
          agreedSubtotal: 720000,
          agreedTotal: 720000,
        });
      expect(createRes.status).toBe(201);
      const orderCode = createRes.body.order.orderCode;

      // TC114 / TC120: Owner can fetch statusHistory, other user blocked
      const ownerDetail = await request(app)
        .get(`/api/account/orders/${orderCode}`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(ownerDetail.status).toBe(200);
      expect(ownerDetail.body.statusHistory.length).toBeGreaterThanOrEqual(1);
      expect(ownerDetail.body.statusHistory[0].newStatus).toBe('PLACED');

      const otherUserReorder = await request(app)
        .post(`/api/orders/${orderCode}/reorder-preview`)
        .set('Authorization', `Bearer ${otherCustomerToken}`)
        .send({});
      expect(otherUserReorder.status).toBe(403);

      // Update live price & deactivate second product
      await prisma.product.update({
        where: { id: activeProductId },
        data: { price: 275000 },
      });
      await prisma.product.update({
        where: { id: inactiveProductId },
        data: { isActive: false },
      });

      const reorderRes = await request(app)
        .post(`/api/orders/${orderCode}/reorder-preview`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({});
      expect(reorderRes.status).toBe(200);
      expect(reorderRes.body.canAddAny).toBe(true);
      expect(reorderRes.body.hasPriceChanges).toBe(true);
      expect(reorderRes.body.validItems).toHaveLength(1);
      expect(reorderRes.body.validItems[0]).toMatchObject({
        productId: activeProductId,
        oldUnitPrice: 250000,
        currentUnitPrice: 275000,
        priceChanged: true,
        adjustedQuantity: 2,
      });
      expect(reorderRes.body.unavailableItems).toHaveLength(1);
      expect(reorderRes.body.unavailableItems[0].reason).toBe('INACTIVE');

      // Restore price for clean seed
      await prisma.product.update({
        where: { id: activeProductId },
        data: { price: 250000 },
      });
    });
  },
);
