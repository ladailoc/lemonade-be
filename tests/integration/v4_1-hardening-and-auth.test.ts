import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedDatabase } from '../../prisma/seed';
import type { createApp } from '../../src/app';
import { getEnv, resetEnvCache } from '../../src/config/env';
import type { advanceOrderStatus as advanceOrderStatusFn } from '../../src/modules/orders/order-status.service';
import { assertIsolatedTestDatabase } from '../setup';

const HAS_TEST_DB = Boolean(process.env.DATABASE_URL_TEST);
const FORCE_INTEGRATION = process.env.RUN_INTEGRATION_TESTS === 'true';

describe.skipIf(!HAS_TEST_DB && !FORCE_INTEGRATION)(
  'V4.1 Phase 3 & 4 Integration: Auth, Hardening, Zero-Total, Expiration & Non-Destructive Seed',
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

      const appMod = await import('../../src/app');
      const statusMod = await import('../../src/modules/orders/order-status.service');
      advanceOrderStatus = statusMod.advanceOrderStatus;

      testPrisma = new PrismaClient({
        datasources: { db: { url: testDbUrl } },
      });
      await testPrisma.$connect();
      app = appMod.createApp();

      await testPrisma.$executeRawUnsafe(`
        TRUNCATE TABLE
          notifications,
          order_status_history,
          coupon_redemptions,
          idempotency_records,
          inventory_reservations,
          payment_attempts,
          order_items,
          orders,
          coupons,
          user_addresses,
          users,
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

    it('TC58-TC65: Auth register, role rejection, login, me, expired token, logout allDevices & change-password revocation', async () => {
      // TC59: Reject role in register body
      const roleInjectRes = await request(app).post('/api/auth/register').send({
        email: 'hacker@example.com',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        fullName: 'Hacker',
        role: 'ADMIN',
      });
      expect(roleInjectRes.status).toBe(400);
      expect(roleInjectRes.body.error.code).toBe('ROLE_FORBIDDEN_IN_REGISTER');

      // TC58: confirmPassword mismatch rejected
      const mismatchRes = await request(app).post('/api/auth/register').send({
        email: 'user1@example.com',
        password: 'Password123!',
        confirmPassword: 'DifferentPassword123!',
        fullName: 'Nguyễn Văn A',
      });
      expect(mismatchRes.status).toBe(400);
      expect(mismatchRes.body.error.code).toBe('VALIDATION_ERROR');

      // TC58: Valid registration normalizes email & phone, returns 201 + JWT
      const regRes = await request(app).post('/api/auth/register').send({
        email: '  NewUser@Example.COM ',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        fullName: 'Lê Thị Bích Ly',
        phone: '+84 912-345.679',
      });
      expect(regRes.status).toBe(201);
      expect(regRes.body.user.email).toBe('newuser@example.com');
      expect(regRes.body.user.phoneNormalized).toBe('0912345679');
      expect(regRes.body.user.role).toBe('CUSTOMER');
      expect(regRes.body.user).not.toHaveProperty('passwordHash');
      expect(typeof regRes.body.accessToken).toBe('string');

      const token1 = regRes.body.accessToken as string;
      const userId = regRes.body.user.id as string;

      // Duplicate email -> 409 EMAIL_EXISTS
      const dupRes = await request(app).post('/api/auth/register').send({
        email: 'newuser@example.com',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        fullName: 'Duplicate',
      });
      expect(dupRes.status).toBe(409);
      expect(dupRes.body.error.code).toBe('EMAIL_EXISTS');

      // TC61: Unauthenticated /me -> 401
      const unauthMe = await request(app).get('/api/auth/me');
      expect(unauthMe.status).toBe(401);

      // TC60: Authenticated /me -> 200
      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token1}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.user.id).toBe(userId);

      // TC63: Expired JWT rejected with 401 TOKEN_EXPIRED
      const env = getEnv();
      const expiredToken = jwt.sign(
        { sub: userId, role: 'CUSTOMER', tv: 1 },
        env.JWT_SECRET,
        { algorithm: 'HS256', expiresIn: -10 },
      );
      const expiredMe = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${expiredToken}`);
      expect(expiredMe.status).toBe(401);
      expect(expiredMe.body.error.code).toBe('TOKEN_EXPIRED');

      // TC64: Logout allDevices=true increments tokenVersion & revokes token1
      const logoutRes = await request(app)
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${token1}`)
        .send({ allDevices: true });
      expect(logoutRes.status).toBe(200);

      const revokedMe = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token1}`);
      expect(revokedMe.status).toBe(401);
      expect(revokedMe.body.error.code).toBe('TOKEN_REVOKED');

      // Login again -> gets token2 (tv: 2)
      const loginRes = await request(app).post('/api/auth/login').send({
        email: 'newuser@example.com',
        password: 'Password123!',
      });
      expect(loginRes.status).toBe(200);
      const token2 = loginRes.body.accessToken as string;

      // TC65: change-password increments tokenVersion & revokes token2 immediately
      const cpRes = await request(app)
        .post('/api/auth/change-password')
        .set('Authorization', `Bearer ${token2}`)
        .send({
          currentPassword: 'Password123!',
          newPassword: 'NewPassword456!',
          confirmNewPassword: 'NewPassword456!',
        });
      expect(cpRes.status).toBe(200);

      const revokedAfterCp = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token2}`);
      expect(revokedAfterCp.status).toBe(401);
      expect(revokedAfterCp.body.error.code).toBe('TOKEN_REVOKED');

      // Login with new password succeeds
      const loginNewRes = await request(app).post('/api/auth/login').send({
        email: 'newuser@example.com',
        password: 'NewPassword456!',
      });
      expect(loginNewRes.status).toBe(200);

      // Disabled account cannot login (403) and existing token fails /me (401)
      await testPrisma.user.update({
        where: { id: userId },
        data: { isActive: false },
      });
      const disabledLogin = await request(app).post('/api/auth/login').send({
        email: 'newuser@example.com',
        password: 'NewPassword456!',
      });
      expect(disabledLogin.status).toBe(403);
      expect(disabledLogin.body.error.code).toBe('ACCOUNT_DISABLED');

      const disabledMe = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${loginNewRes.body.accessToken}`);
      expect(disabledMe.status).toBe(401);
      expect(disabledMe.body.error.code).toBe('ACCOUNT_DISABLED');
    });

    it('TC62: requireAdmin rejects CUSTOMER with 403 and allows seeded ADMIN', async () => {
      const { requireAdmin } = await import('../../src/middleware/jwt-auth');
      const customerLogin = await request(app).post('/api/auth/login').send({
        email: 'customer-demo@lemonade.local',
        password: 'CustomerDemo@2026!',
      });
      expect(customerLogin.status).toBe(200);

      const env = getEnv();
      const adminLogin = await request(app).post('/api/auth/login').send({
        email: env.ADMIN_SEED_EMAIL,
        password: env.ADMIN_SEED_PASSWORD,
      });
      expect(adminLogin.status).toBe(200);
      expect(adminLogin.body.user.role).toBe('ADMIN');

      expect(() =>
        requireAdmin(
          { user: customerLogin.body.user } as unknown as Parameters<typeof requireAdmin>[0],
          {} as Parameters<typeof requireAdmin>[1],
          () => {},
        ),
      ).toThrow();

      let adminPassed = false;
      requireAdmin(
        { user: adminLogin.body.user } as unknown as Parameters<typeof requireAdmin>[0],
        {} as Parameters<typeof requireAdmin>[1],
        () => {
          adminPassed = true;
        },
      );
      expect(adminPassed).toBe(true);
    });

    it('Authenticated order ownership, statusHistory & TC89 safe idempotency replay', async () => {
      const customerLogin = await request(app).post('/api/auth/login').send({
        email: 'customer-demo@lemonade.local',
        password: 'CustomerDemo@2026!',
      });
      const customerToken = customerLogin.body.accessToken as string;

      const otherReg = await request(app).post('/api/auth/register').send({
        email: 'other-customer@example.com',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        fullName: 'Other Customer',
      });
      const otherToken = otherReg.body.accessToken as string;

      const prod = await testPrisma.product.findFirstOrThrow({
        where: { slug: 'son-bong-cang-mong-butter-gloss' },
      });

      const idemKey = crypto.randomUUID();
      const createRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .set('Idempotency-Key', idemKey)
        .send({
          mode: 'buy-now',
          customerName: 'Nguyễn Minh Thư',
          customerPhone: '0912345678',
          province: 'TP. Hồ Chí Minh',
          addressDetail: '123 Lê Lợi, Quận 1',
          paymentMethod: 'BANK_TRANSFER',
          items: [{ productId: prod.id, variantId: null, quantity: 1 }],
        });

      expect(createRes.status).toBe(201);
      const orderCode = createRes.body.order.orderCode as string;

      // TC89: IdempotencyRecord in DB must NEVER contain raw orderAccessToken
      const idemRow = await testPrisma.idempotencyRecord.findUniqueOrThrow({
        where: { idempotencyKey: idemKey },
      });
      expect(JSON.stringify(idemRow.responseBody)).not.toContain('orderAccessToken');
      expect(JSON.stringify(idemRow.responseBody)).not.toContain(
        createRes.body.orderAccessToken,
      );

      // Owner can read order WITHOUT X-Order-Token
      const ownerGet = await request(app)
        .get(`/api/orders/${orderCode}`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(ownerGet.status).toBe(200);
      expect(ownerGet.body.order.orderCode).toBe(orderCode);
      expect(ownerGet.body.statusHistory).toHaveLength(1);
      expect(ownerGet.body.statusHistory[0].newStatus).toBe('PENDING_PAYMENT');

      // Other customer without X-Order-Token is blocked with 403
      const otherGet = await request(app)
        .get(`/api/orders/${orderCode}`)
        .set('Authorization', `Bearer ${otherToken}`);
      expect(otherGet.status).toBe(403);

      // Verify payment -> records history + notification
      const simRes = await request(app)
        .post('/api/sandbox/payments/simulate')
        .set('X-Simulator-Key', simHeaderKey)
        .send({
          orderCode,
          paymentCode: createRes.body.paymentAttempt.paymentCode,
          transactionId: `SBX-AUTH-${Date.now()}`,
          amount: createRes.body.order.totalAmount,
          outcome: 'SUCCESS',
        });
      expect(simRes.status).toBe(200);

      await advanceOrderStatus(testPrisma, {
        orderCode,
        targetStatus: 'CONFIRMED',
      });

      const ownerAfterAdvance = await request(app)
        .get(`/api/orders/${orderCode}`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(ownerAfterAdvance.status).toBe(200);
      expect(ownerAfterAdvance.body.statusHistory.map((s: { newStatus: string }) => s.newStatus)).toEqual([
        'PENDING_PAYMENT',
        'PLACED',
        'CONFIRMED',
      ]);

      const notifications = await testPrisma.notification.findMany({
        where: { userId: customerLogin.body.user.id },
      });
      expect(notifications.length).toBeGreaterThanOrEqual(3);
    });

    it('TC82: totalAmount === 0 rejects BANK_TRANSFER and auto-settles COD as PLACED/PAID with 0 PaymentAttempts', async () => {
      const prod = await testPrisma.product.findFirstOrThrow({
        where: { slug: 'phan-nuoc-cushion-matte-glow' },
        include: { variants: true },
      });

      const now = new Date();
      await testPrisma.coupon.create({
        data: {
          code: 'FREE100',
          name: 'Giảm 100% kiểm thử đơn 0đ',
          discountType: 'PERCENT',
          discountValue: 100,
          minOrderAmount: 0,
          usageLimit: 10,
          usedCount: 0,
          perUserLimit: 5,
          isPublic: false,
          memberOnly: false,
          firstOrderOnly: false,
          isActive: true,
          startsAt: new Date(now.getTime() - 60_000),
          expiresAt: new Date(now.getTime() + 24 * 60 * 60_000),
        },
      });

      // Quantity 2 * 389,000 = 778,000 >= 500,000 -> baseShippingFee = 0 -> totalAmount = 0
      const bankTransferZero = await request(app)
        .post('/api/orders')
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          mode: 'buy-now',
          customerName: 'Nguyễn Minh Thư',
          customerPhone: '0912345678',
          province: 'TP. Hồ Chí Minh',
          addressDetail: '123 Lê Lợi, Quận 1',
          paymentMethod: 'BANK_TRANSFER',
          couponCode: 'FREE100',
          items: [{ productId: prod.id, variantId: prod.variants[0]!.id, quantity: 2 }],
          agreedTotal: 0,
        });
      expect(bankTransferZero.status).toBe(400);
      expect(bankTransferZero.body.error.code).toBe('ZERO_TOTAL_REQUIRES_NO_TRANSFER');

      const codZero = await request(app)
        .post('/api/orders')
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          mode: 'buy-now',
          customerName: 'Nguyễn Minh Thư',
          customerPhone: '0912345678',
          province: 'TP. Hồ Chí Minh',
          addressDetail: '123 Lê Lợi, Quận 1',
          paymentMethod: 'COD',
          couponCode: 'FREE100',
          items: [{ productId: prod.id, variantId: prod.variants[0]!.id, quantity: 2 }],
          agreedTotal: 0,
        });
      expect(codZero.status).toBe(201);
      expect(codZero.body.order.totalAmount).toBe(0);
      expect(codZero.body.order.orderStatus).toBe('PLACED');
      expect(codZero.body.order.paymentStatus).toBe('PAID');
      expect(codZero.body.paymentAttempt).toBeNull();

      const attempts = await testPrisma.paymentAttempt.count({
        where: { orderId: codZero.body.order.id },
      });
      expect(attempts).toBe(0);

      const reservations = await testPrisma.inventoryReservation.findMany({
        where: { orderId: codZero.body.order.id },
      });
      expect(reservations[0]?.status).toBe('COMMITTED');

      const redemptions = await testPrisma.couponRedemption.findMany({
        where: { orderId: codZero.body.order.id },
      });
      expect(redemptions[0]?.status).toBe('REDEEMED');
    });

    it('TC84 & TC85: Expiration cleanup releases HELD reservations on FAILED attempts past 15m + coupon, while skipping PAID orders', async () => {
      const prod = await testPrisma.product.findFirstOrThrow({
        where: { slug: 'mascara-chuot-mi-cong-curl-fix' },
      });
      await testPrisma.product.update({
        where: { id: prod.id },
        data: { stockQuantity: 10 },
      });

      const now = new Date();
      const coupon = await testPrisma.coupon.create({
        data: {
          code: 'SAVE30K',
          name: 'Giảm 30K',
          discountType: 'FIXED',
          discountValue: 30000,
          minOrderAmount: 100000,
          usageLimit: 5,
          usedCount: 0,
          perUserLimit: 5,
          isPublic: true,
          memberOnly: false,
          firstOrderOnly: false,
          isActive: true,
          startsAt: new Date(now.getTime() - 60_000),
          expiresAt: new Date(now.getTime() + 24 * 60 * 60_000),
        },
      });

      // 1. Create BANK_TRANSFER order with SAVE30K
      const orderRes = await request(app)
        .post('/api/orders')
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          mode: 'buy-now',
          customerName: 'La Thanh Thảo',
          customerPhone: '0912345688',
          province: 'Hà Nội',
          addressDetail: '10 Tràng Tiền, Hoàn Kiếm',
          paymentMethod: 'BANK_TRANSFER',
          couponCode: 'SAVE30K',
          items: [{ productId: prod.id, variantId: null, quantity: 2 }],
        });
      expect(orderRes.status).toBe(201);

      // Verify stock is 8 and coupon usedCount is 1
      expect(
        (await testPrisma.product.findUniqueOrThrow({ where: { id: prod.id } })).stockQuantity,
      ).toBe(8);
      expect(
        (await testPrisma.coupon.findUniqueOrThrow({ where: { id: coupon.id } })).usedCount,
      ).toBe(1);

      // Fail attempt (attempt -> FAILED, reservation stays HELD!)
      const failRes = await request(app)
        .post('/api/sandbox/payments/simulate')
        .set('X-Simulator-Key', simHeaderKey)
        .send({
          orderCode: orderRes.body.order.orderCode,
          paymentCode: orderRes.body.paymentAttempt.paymentCode,
          transactionId: `SBX-FAIL-HELD-${Date.now()}`,
          amount: orderRes.body.order.totalAmount,
          outcome: 'FAIL',
        });
      expect(failRes.status).toBe(200);
      expect(failRes.body.paymentAttempt.status).toBe('FAILED');

      // Force HELD reservation expires_at into the past
      await testPrisma.inventoryReservation.updateMany({
        where: { orderId: orderRes.body.order.id },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });

      // TC85 guard: also create a PAID order whose reservation timestamp is somehow in the past (should NEVER be touched)
      const paidOrderRes = await request(app)
        .post('/api/orders')
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          mode: 'buy-now',
          customerName: 'Paid User',
          customerPhone: '0912345699',
          province: 'Hà Nội',
          addressDetail: '20 Tràng Tiền, Hoàn Kiếm',
          paymentMethod: 'BANK_TRANSFER',
          items: [{ productId: prod.id, variantId: null, quantity: 1 }],
        });
      expect(paidOrderRes.status).toBe(201);

      await request(app)
        .post('/api/sandbox/payments/simulate')
        .set('X-Simulator-Key', simHeaderKey)
        .send({
          orderCode: paidOrderRes.body.order.orderCode,
          paymentCode: paidOrderRes.body.paymentAttempt.paymentCode,
          transactionId: `SBX-PAID-${Date.now()}`,
          amount: paidOrderRes.body.order.totalAmount,
          outcome: 'SUCCESS',
        });

      await testPrisma.inventoryReservation.updateMany({
        where: { orderId: paidOrderRes.body.order.id },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });

      // Stock is currently 7 (10 - 2 - 1)
      expect(
        (await testPrisma.product.findUniqueOrThrow({ where: { id: prod.id } })).stockQuantity,
      ).toBe(7);

      // Run expiration cleanup job -> should release the 2 HELD units from the FAILED attempt order + release SAVE30K, and skip PAID order!
      const cronRes = await request(app)
        .post('/api/internal/jobs/expire-payments')
        .set('X-Cron-Secret', cronHeaderKey);
      expect(cronRes.status).toBe(200);
      expect(cronRes.body.releasedReservationsCount).toBe(1);

      expect(
        (await testPrisma.product.findUniqueOrThrow({ where: { id: prod.id } })).stockQuantity,
      ).toBe(9);
      expect(
        (await testPrisma.coupon.findUniqueOrThrow({ where: { id: coupon.id } })).usedCount,
      ).toBe(0);

      const releasedRedemption = await testPrisma.couponRedemption.findFirstOrThrow({
        where: { orderId: orderRes.body.order.id },
      });
      expect(releasedRedemption.status).toBe('RELEASED');

      const paidReservation = await testPrisma.inventoryReservation.findFirstOrThrow({
        where: { orderId: paidOrderRes.body.order.id },
      });
      expect(paidReservation.status).toBe('COMMITTED');
    });

    it('TC148 & CORS: Idempotent seed never overwrites modified price/stock/password and CORS allows X-Chat-Token', async () => {
      const corsRes = await request(app)
        .options('/api/health')
        .set('Origin', 'http://localhost:3000')
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'Content-Type, X-Chat-Token');
      expect(corsRes.status).toBe(204);
      expect(corsRes.headers['access-control-allow-headers']).toContain('X-Chat-Token');

      const prod = await testPrisma.product.findFirstOrThrow({
        where: { slug: 'phan-phu-kiem-dau-silk-powder' },
      });
      await testPrisma.product.update({
        where: { id: prod.id },
        data: { price: 265000, stockQuantity: 77 },
      });

      const customer = await testPrisma.user.findUniqueOrThrow({
        where: { email: 'customer-demo@lemonade.local' },
      });
      const customHash = '$2a$10$customhashnotoverwritten0000000000000000000000000000';
      await testPrisma.user.update({
        where: { id: customer.id },
        data: { passwordHash: customHash },
      });

      await seedDatabase(testPrisma);

      const afterProd = await testPrisma.product.findUniqueOrThrow({
        where: { id: prod.id },
      });
      expect(afterProd.price).toBe(265000);
      expect(afterProd.stockQuantity).toBe(77);

      const afterCustomer = await testPrisma.user.findUniqueOrThrow({
        where: { id: customer.id },
      });
      expect(afterCustomer.passwordHash).toBe(customHash);
    });
  },
);
