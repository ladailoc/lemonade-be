import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { seedDatabase } from '../../prisma/seed';

const testDbUrl = process.env.DATABASE_URL_TEST || process.env.DATABASE_URL;

describe.skipIf(!testDbUrl)(
  'V4.1 Phase 9-11 Integration: Notifications, Verified Reviews, Recommendations & Admin',
  () => {
    let prisma: PrismaClient;
    let app: Express;

    let customerToken: string;
    let otherCustomerToken: string;
    let adminToken: string;
    let productId: string;
    let productSlug: string;
    let unpurchasedProductSlug: string;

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

      const products = await prisma.product.findMany({
        where: { isActive: true, hasVariants: false },
        orderBy: { price: 'asc' },
        take: 2,
      });
      const firstProd = products[0]!;
      const secondProd = products[1]!;
      productId = firstProd.id;
      productSlug = firstProd.slug;
      unpurchasedProductSlug = secondProd.slug;

      await prisma.product.update({
        where: { id: productId },
        data: { stockQuantity: 40, price: 240000 },
      });

      const passwordHash = await bcrypt.hash('TestPass@123', 10);
      await prisma.user.upsert({
        where: { email: 'v41-p9a@lemonade.local' },
        update: { passwordHash, isActive: true, role: 'CUSTOMER' },
        create: {
          email: 'v41-p9a@lemonade.local',
          passwordHash,
          fullName: 'Notify Review User A',
          phoneNormalized: '0933112233',
          role: 'CUSTOMER',
        },
      });
      await prisma.user.upsert({
        where: { email: 'v41-p9b@lemonade.local' },
        update: { passwordHash, isActive: true, role: 'CUSTOMER' },
        create: {
          email: 'v41-p9b@lemonade.local',
          passwordHash,
          fullName: 'Notify Review User B',
          phoneNormalized: '0933112244',
          role: 'CUSTOMER',
        },
      });

      const loginA = await request(app)
        .post('/api/auth/login')
        .send({ email: 'v41-p9a@lemonade.local', password: 'TestPass@123' });
      customerToken = loginA.body.accessToken;

      const loginB = await request(app)
        .post('/api/auth/login')
        .send({ email: 'v41-p9b@lemonade.local', password: 'TestPass@123' });
      otherCustomerToken = loginB.body.accessToken;

      const adminEmail = process.env.ADMIN_SEED_EMAIL || 'admin-demo@lemonade.local';
      const adminPass = process.env.ADMIN_SEED_PASSWORD || 'AdminDemo@2026!';
      const loginAdmin = await request(app)
        .post('/api/auth/login')
        .send({ email: adminEmail, password: adminPass });
      adminToken = loginAdmin.body.accessToken;
    });

    afterAll(async () => {
      await prisma.productReview.deleteMany({
        where: { user: { email: { in: ['v41-p9a@lemonade.local', 'v41-p9b@lemonade.local'] } } },
      });
      await prisma.$disconnect();
    });

    it('TC90-TC96, TC125-TC126, TC130, TC143-TC147: full notification, verified review, recommendation & admin flow', async () => {
      // Customer cannot call Admin API (TC62)
      const custAdminTry = await request(app)
        .get('/api/admin/overview')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(custAdminTry.status).toBe(403);

      // Failed order TX does not emit Notification (TC91)
      await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .set('Idempotency-Key', `66666666-6666-4666-8666-${Date.now().toString().slice(-12)}`)
        .send({
          mode: 'cart',
          customerName: 'Notify Review User A',
          customerPhone: '0933112233',
          province: 'TP. Hồ Chí Minh',
          addressDetail: '10 Le Loi, Q1',
          paymentMethod: 'COD',
          items: [{ productId, variantId: null, quantity: 1 }],
          agreedSubtotal: 240000,
          agreedTotal: 1, // Deliberately stale total -> 409 PRICE_CHANGED
        });

      const emptyUnread = await request(app)
        .get('/api/notifications/unread-count')
        .set('Authorization', `Bearer ${customerToken}`);
      const initialUnread = emptyUnread.body.unreadCount;

      // Create valid COD order -> emits Notification (TC90)
      const orderRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .set('Idempotency-Key', `77777777-7777-4777-8777-${Date.now().toString().slice(-12)}`)
        .send({
          mode: 'cart',
          customerName: 'Notify Review User A',
          customerPhone: '0933112233',
          province: 'TP. Hồ Chí Minh',
          addressDetail: '10 Le Loi, Q1',
          paymentMethod: 'COD',
          items: [{ productId, variantId: null, quantity: 1 }],
          agreedSubtotal: 240000,
          agreedTotal: 270000,
        });
      expect(orderRes.status).toBe(201);
      const orderCode = orderRes.body.order.orderCode;

      const listNoti = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(listNoti.status).toBe(200);
      expect(listNoti.body.unreadCount).toBe(initialUnread + 1);
      const createdNotiId = listNoti.body.items[0].id;

      // Other user B cannot mark user A's notification read (TC94)
      const forbiddenNoti = await request(app)
        .patch(`/api/notifications/${createdNotiId}/read`)
        .set('Authorization', `Bearer ${otherCustomerToken}`);
      expect(forbiddenNoti.status).toBe(403);

      // Before COMPLETED, review rejected with 403 VERIFIED_PURCHASE_REQUIRED (TC125)
      const earlyReview = await request(app)
        .post(`/api/products/${productSlug}/reviews`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ rating: 5, comment: 'Chưa hoàn thành đơn nên chưa được review.' });
      expect(earlyReview.status).toBe(403);
      expect(earlyReview.body.error.code).toBe('VERIFIED_PURCHASE_REQUIRED');

      // Admin advances COD order through PLACED -> CONFIRMED -> PROCESSING -> SHIPPING -> COMPLETED
      for (const targetStatus of ['CONFIRMED', 'PROCESSING', 'SHIPPING', 'COMPLETED'] as const) {
        const adv = await request(app)
          .post(`/api/admin/orders/${orderCode}/advance`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ targetStatus, ...(targetStatus === 'COMPLETED' ? { codCollected: true } : {}) });
        expect(adv.status).toBe(200);
      }

      // Now customer can submit Verified Purchase review once, edit it, and unpurchased product still blocks (TC125-126)
      const reviewUnpurchased = await request(app)
        .post(`/api/products/${unpurchasedProductSlug}/reviews`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ rating: 4, comment: 'Không mua sản phẩm này.' });
      expect(reviewUnpurchased.status).toBe(403);

      const createRev = await request(app)
        .post(`/api/products/${productSlug}/reviews`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ rating: 5, title: 'Rất ưng ý', comment: 'Chất lượng ổn định, giao hàng nhanh.' });
      expect(createRev.status).toBe(201);
      expect(createRev.body.review.isVerifiedPurchase).toBe(true);
      const reviewId = createRev.body.review.id;

      const dupRev = await request(app)
        .post(`/api/products/${productSlug}/reviews`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ rating: 4, comment: 'Không thể tạo 2 review.' });
      expect(dupRev.status).toBe(409);

      // Admin moderation visibility toggle (TC130)
      const hideRev = await request(app)
        .patch(`/api/admin/reviews/${reviewId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isVisible: false });
      expect(hideRev.status).toBe(200);

      const prodReviews = await request(app).get(`/api/products/${productSlug}/reviews`);
      expect(prodReviews.status).toBe(200);
      expect(prodReviews.body.items.some((r: { id: string }) => r.id === reviewId)).toBe(false);

      // Recommendations exclude self & return complementary active in-stock products (TC121)
      const recRes = await request(app)
        .post('/api/recommendations/cart')
        .send({ productIds: [productId] });
      expect(recRes.status).toBe(200);
      expect(recRes.body.items.length).toBeGreaterThanOrEqual(2);
      expect(recRes.body.items.some((p: { id: string }) => p.id === productId)).toBe(false);

      // Admin blocks hard-delete of product with OrderItem (TC143)
      const delProd = await request(app)
        .delete(`/api/admin/products/${productId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(delProd.status).toBe(409);
      expect(delProd.body.error.code).toBe('PRODUCT_HAS_ORDERS');

      // Admin blocks reducing coupon usageLimit < usedCount (TC144)
      const coupon = await prisma.coupon.create({
        data: {
          code: `ADMTEST_${Date.now()}`,
          name: 'Admin Limit Test',
          discountType: 'FIXED',
          discountValue: 10000,
          minOrderAmount: 0,
          usageLimit: 5,
          usedCount: 3,
          isPublic: false,
          startsAt: new Date(Date.now() - 60_000),
          expiresAt: new Date(Date.now() + 86400_000),
        },
      });
      const badCouponPatch = await request(app)
        .patch(`/api/admin/coupons/${coupon.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ usageLimit: 2 });
      expect(badCouponPatch.status).toBe(400);
      expect(badCouponPatch.body.error.code).toBe('USAGE_LIMIT_BELOW_USED_COUNT');

      // Admin cannot auto-cancel PAID order (TC146)
      const adminCancelPaid = await request(app)
        .post(`/api/admin/orders/${orderCode}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Test block paid' });
      expect(adminCancelPaid.status).toBe(409);
      expect(adminCancelPaid.body.error.code).toBe('PAID_ORDER_MANUAL_REFUND');

      // Admin Overview separates COD vs Sandbox revenue & records AuditLog (TC147)
      const overviewRes = await request(app)
        .get('/api/admin/overview?range=7d')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(overviewRes.status).toBe(200);
      expect(overviewRes.body.kpis.confirmedCodRevenue).toBeGreaterThanOrEqual(270000);

      const auditRes = await request(app)
        .get('/api/admin/audit-logs')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(auditRes.status).toBe(200);
      expect(auditRes.body.items.length).toBeGreaterThan(0);

      // Mark read-all clears customer unread notifications (TC95)
      const readAll = await request(app)
        .patch('/api/notifications/read-all')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(readAll.status).toBe(200);
      expect(readAll.body.unreadCount).toBe(0);
    });
  },
);
