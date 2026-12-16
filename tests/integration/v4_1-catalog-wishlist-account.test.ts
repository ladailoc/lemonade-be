import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedDatabase } from '../../prisma/seed';
import type { createApp } from '../../src/app';
import { resetEnvCache } from '../../src/config/env';
import { assertIsolatedTestDatabase } from '../setup';

const HAS_TEST_DB = Boolean(process.env.DATABASE_URL_TEST);
const FORCE_INTEGRATION = process.env.RUN_INTEGRATION_TESTS === 'true';

describe.skipIf(!HAS_TEST_DB && !FORCE_INTEGRATION)(
  'V4.1 Phase 5 & 6 Integration: 6 Categories/28 Products Seed, Wishlist, Account & Address Book',
  () => {
    let testPrisma: PrismaClient;
    let app: ReturnType<typeof createApp>;

    beforeAll(async () => {
      const testDbUrl = assertIsolatedTestDatabase();
      process.env.DATABASE_URL = testDbUrl;
      process.env.DIRECT_URL = testDbUrl;
      resetEnvCache();

      const appMod = await import('../../src/app');

      testPrisma = new PrismaClient({
        datasources: { db: { url: testDbUrl } },
      });
      await testPrisma.$connect();
      app = appMod.createApp();

      await testPrisma.$executeRawUnsafe(`
        TRUNCATE TABLE
          product_reviews,
          wishlist_items,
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

    async function registerAndLogin(email: string, fullName: string, phone?: string) {
      const res = await request(app).post('/api/auth/register').send({
        email,
        password: 'Password123!',
        confirmPassword: 'Password123!',
        fullName,
        phone,
      });
      expect(res.status).toBe(201);
      return {
        userId: res.body.user.id as string,
        token: res.body.accessToken as string,
      };
    }

    it('TC55, TC56, TC148: 6 active categories, 28 unique products with unique images, sane prices & reviewSummary computation', async () => {
      const run1 = await seedDatabase(testPrisma);
      const run2 = await seedDatabase(testPrisma);
      expect(run1.categoriesCount).toBe(6);
      expect(run1.productsCount).toBe(28);
      expect(run2).toEqual(run1);

      const catsRes = await request(app).get('/api/categories');
      expect(catsRes.status).toBe(200);
      expect(catsRes.body.items).toHaveLength(6);
      expect(
        catsRes.body.items.map((c: { slug: string; activeProductCount: number }) => ({
          slug: c.slug,
          count: c.activeProductCount,
        })),
      ).toEqual([
        { slug: 'son-moi', count: 5 },
        { slug: 'trang-diem-mat', count: 5 },
        { slug: 'trang-diem-mat-eye', count: 5 },
        { slug: 'chong-nang-duong-da', count: 5 },
        { slug: 'tay-trang-lam-sach', count: 4 },
        { slug: 'dung-cu-trang-diem', count: 4 },
      ]);

      const prodsRes = await request(app).get('/api/products?pageSize=48');
      expect(prodsRes.status).toBe(200);
      expect(prodsRes.body.total).toBe(28);
      expect(prodsRes.body.items).toHaveLength(28);

      const uniqueThumbs = new Set(
        prodsRes.body.items.map((p: { thumbnailUrl: string }) => p.thumbnailUrl),
      );
      expect(uniqueThumbs.size).toBe(28);

      // Verify reviewSummary computes only isVisible = true reviews
      const targetProd = await testPrisma.product.findUniqueOrThrow({
        where: { slug: 'kem-chong-nang-nang-tong-peach-tone-up' },
      });
      const reviewer1 = await registerAndLogin('rev1@example.com', 'Reviewer One');
      const reviewer2 = await registerAndLogin('rev2@example.com', 'Reviewer Two');
      const reviewer3 = await registerAndLogin('rev3@example.com', 'Reviewer Three');

      await testPrisma.productReview.createMany({
        data: [
          {
            productId: targetProd.id,
            userId: reviewer1.userId,
            rating: 5,
            comment: 'Rất dịu nhẹ và nâng tông đẹp.',
            isVerifiedPurchase: true,
            isVisible: true,
          },
          {
            productId: targetProd.id,
            userId: reviewer2.userId,
            rating: 4,
            comment: 'Thấm nhanh không bết.',
            isVerifiedPurchase: true,
            isVisible: true,
          },
          {
            productId: targetProd.id,
            userId: reviewer3.userId,
            rating: 1,
            comment: 'Hidden spam review.',
            isVerifiedPurchase: false,
            isVisible: false,
          },
        ],
      });

      const listWithReview = await request(app).get(
        '/api/products?category=chong-nang-duong-da&pageSize=12',
      );
      expect(listWithReview.status).toBe(200);
      const matched = listWithReview.body.items.find(
        (p: { id: string }) => p.id === targetProd.id,
      );
      expect(matched.reviewSummary).toEqual({ avgRating: 4.5, totalReviews: 2 });

      const detailRes = await request(app).get(
        '/api/products/kem-chong-nang-nang-tong-peach-tone-up',
      );
      expect(detailRes.status).toBe(200);
      expect(detailRes.body.reviewSummary).toEqual({
        avgRating: 4.5,
        totalReviews: 2,
        breakdown: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 1 },
      });
      expect(detailRes.body.images.length).toBeGreaterThanOrEqual(1);
    });

    it('TC57: deactivating a category hides its products from listing/detail and blocks checkout', async () => {
      const toolsCat = await testPrisma.category.findUniqueOrThrow({
        where: { slug: 'dung-cu-trang-diem' },
      });
      const brushProd = await testPrisma.product.findUniqueOrThrow({
        where: { slug: 'bo-5-co-trang-diem-peach-essential' },
      });

      try {
        await testPrisma.category.update({
          where: { id: toolsCat.id },
          data: { isActive: false },
        });

        const catsRes = await request(app).get('/api/categories');
        expect(catsRes.status).toBe(200);
        expect(
          catsRes.body.items.some((c: { slug: string }) => c.slug === 'dung-cu-trang-diem'),
        ).toBe(false);

        const listRes = await request(app).get('/api/products?pageSize=48');
        expect(listRes.status).toBe(200);
        expect(listRes.body.total).toBe(24);
        expect(
          listRes.body.items.some((p: { id: string }) => p.id === brushProd.id),
        ).toBe(false);

        const detailRes = await request(app).get(
          '/api/products/bo-5-co-trang-diem-peach-essential',
        );
        expect(detailRes.status).toBe(404);
        expect(detailRes.body.error.code).toBe('PRODUCT_NOT_FOUND');

        const orderRes = await request(app)
          .post('/api/orders')
          .set('Idempotency-Key', crypto.randomUUID())
          .send({
            mode: 'buy-now',
            customerName: 'Nguyễn Văn Test',
            customerPhone: '0912345678',
            province: 'TP. Hồ Chí Minh',
            addressDetail: '12 Nguyễn Huệ, Quận 1',
            paymentMethod: 'COD',
            items: [{ productId: brushProd.id, variantId: null, quantity: 1 }],
          });
        expect(orderRes.status).toBe(409);
        expect(orderRes.body.error.code).toBe('PRODUCT_INACTIVE');
      } finally {
        await testPrisma.category.update({
          where: { id: toolsCat.id },
          data: { isActive: true },
        });
      }
    });

    it('TC127 & TC131: Wishlist auth guard, idempotent PUT/DELETE, inactive rejection (404) & merge', async () => {
      const unauthRes = await request(app).get('/api/wishlist');
      expect(unauthRes.status).toBe(401);
      expect(unauthRes.headers['cache-control']).toContain('no-store');

      const user = await registerAndLogin('wishlist-user@example.com', 'Wishlist User');

      const p1 = await testPrisma.product.findUniqueOrThrow({
        where: { slug: 'kem-chong-nang-nang-tong-peach-tone-up' },
      });
      const p2 = await testPrisma.product.findUniqueOrThrow({
        where: { slug: 'nuoc-tay-trang-diu-nhe-micellar-peach' },
      });
      const p3 = await testPrisma.product.findUniqueOrThrow({
        where: { slug: 'bo-5-co-trang-diem-peach-essential' },
      });
      const inactiveProd = await testPrisma.product.findUniqueOrThrow({
        where: { slug: 'kep-bam-mi-cong-tu-nhien-champagne' },
      });

      // PUT idempotent twice
      const put1 = await request(app)
        .put(`/api/wishlist/${p1.id}`)
        .set('Authorization', `Bearer ${user.token}`);
      expect(put1.status).toBe(200);
      expect(put1.body.saved).toBe(true);

      const put2 = await request(app)
        .put(`/api/wishlist/${p1.id}`)
        .set('Authorization', `Bearer ${user.token}`);
      expect(put2.status).toBe(200);

      const countRows = await testPrisma.wishlistItem.count({
        where: { userId: user.userId, productId: p1.id },
      });
      expect(countRows).toBe(1);

      // TC131: Inactive product rejected with 404
      await testPrisma.product.update({
        where: { id: inactiveProd.id },
        data: { isActive: false },
      });
      try {
        const putInactive = await request(app)
          .put(`/api/wishlist/${inactiveProd.id}`)
          .set('Authorization', `Bearer ${user.token}`);
        expect(putInactive.status).toBe(404);
        expect(putInactive.body.error.code).toBe('PRODUCT_NOT_FOUND');

        // TC127: Merge guest wishlist [p1 (dup), p2, p3, inactiveProd] -> skips inactive & duplicates
        const mergeRes = await request(app)
          .post('/api/wishlist/merge')
          .set('Authorization', `Bearer ${user.token}`)
          .send({
            productIds: [p1.id, p2.id, p3.id, p2.id, inactiveProd.id],
          });
        expect(mergeRes.status).toBe(200);
        expect(mergeRes.body.total).toBe(3);
        const ids = mergeRes.body.items.map((item: { productId: string }) => item.productId);
        expect(ids).toContain(p1.id);
        expect(ids).toContain(p2.id);
        expect(ids).toContain(p3.id);
        expect(ids).not.toContain(inactiveProd.id);
      } finally {
        await testPrisma.product.update({
          where: { id: inactiveProd.id },
          data: { isActive: true },
        });
      }

      // Idempotent DELETE twice
      const del1 = await request(app)
        .delete(`/api/wishlist/${p2.id}`)
        .set('Authorization', `Bearer ${user.token}`);
      expect(del1.status).toBe(200);
      expect(del1.body.removed).toBe(true);

      const del2 = await request(app)
        .delete(`/api/wishlist/${p2.id}`)
        .set('Authorization', `Bearer ${user.token}`);
      expect(del2.status).toBe(200);

      const afterGet = await request(app)
        .get('/api/wishlist')
        .set('Authorization', `Bearer ${user.token}`);
      expect(afterGet.status).toBe(200);
      expect(afterGet.body.total).toBe(2);
    });

    it('TC69: Account profile update, personal order history & cross-user order isolation', async () => {
      const custA = await registerAndLogin('cust-a@example.com', 'Customer A', '0911111111');
      const custB = await registerAndLogin('cust-b@example.com', 'Customer B', '0922222222');

      const profileGet = await request(app)
        .get('/api/account/profile')
        .set('Authorization', `Bearer ${custA.token}`);
      expect(profileGet.status).toBe(200);
      expect(profileGet.headers['cache-control']).toContain('no-store');
      expect(profileGet.body.user.email).toBe('cust-a@example.com');

      const profilePatch = await request(app)
        .patch('/api/account/profile')
        .set('Authorization', `Bearer ${custA.token}`)
        .send({ fullName: 'Nguyễn Minh A', phone: '+84 912-000.111' });
      expect(profilePatch.status).toBe(200);
      expect(profilePatch.body.user.fullName).toBe('Nguyễn Minh A');
      expect(profilePatch.body.user.phoneNormalized).toBe('0912000111');

      const prod = await testPrisma.product.findUniqueOrThrow({
        where: { slug: 'sua-rua-mat-bot-min-can-bang-ph' },
      });

      const orderRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${custA.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          mode: 'buy-now',
          customerName: 'Nguyễn Minh A',
          customerPhone: '0912000111',
          province: 'Hà Nội',
          addressDetail: '18 Lý Thường Kiệt, Hoàn Kiếm',
          paymentMethod: 'BANK_TRANSFER',
          items: [{ productId: prod.id, variantId: null, quantity: 1 }],
        });
      expect(orderRes.status).toBe(201);
      const orderCodeA = orderRes.body.order.orderCode as string;

      // Customer A sees their order
      const listA = await request(app)
        .get('/api/account/orders')
        .set('Authorization', `Bearer ${custA.token}`);
      expect(listA.status).toBe(200);
      expect(listA.body.total).toBe(1);
      expect(listA.body.items[0].orderCode).toBe(orderCodeA);

      // Customer A detail returns full order + history + attempt + serverTime
      const detailA = await request(app)
        .get(`/api/account/orders/${orderCodeA}`)
        .set('Authorization', `Bearer ${custA.token}`);
      expect(detailA.status).toBe(200);
      expect(detailA.body.order.orderCode).toBe(orderCodeA);
      expect(detailA.body.orderItems).toHaveLength(1);
      expect(detailA.body.statusHistory).toHaveLength(1);
      expect(detailA.body.currentPaymentAttempt.status).toBe('PENDING');
      expect(typeof detailA.body.serverTime).toBe('string');

      // TC69: Customer B sees 0 orders and gets 403 on Customer A's order
      const listB = await request(app)
        .get('/api/account/orders')
        .set('Authorization', `Bearer ${custB.token}`);
      expect(listB.status).toBe(200);
      expect(listB.body.total).toBe(0);

      const forbiddenB = await request(app)
        .get(`/api/account/orders/${orderCodeA}`)
        .set('Authorization', `Bearer ${custB.token}`);
      expect(forbiddenB.status).toBe(403);
      expect(forbiddenB.body.error.code).toBe('FORBIDDEN');
    });

    it('TC98-TC105: Address Book max 10, concurrent default swap, delete-default promotion, ownership, snapshot immutability & guest checkout', async () => {
      const owner = await registerAndLogin('addr-owner@example.com', 'Address Owner');
      const stranger = await registerAndLogin('addr-stranger@example.com', 'Address Stranger');

      // Create 1st address -> auto isDefault = true
      const create1 = await request(app)
        .post('/api/account/addresses')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          recipientName: 'Trần Thu Hà',
          recipientPhone: '+84 912-345.001',
          province: 'TP. Hồ Chí Minh',
          addressDetail: '01 Đồng Khởi, Quận 1',
          label: 'Nhà riêng',
        });
      expect(create1.status).toBe(201);
      expect(create1.body.address.isDefault).toBe(true);
      expect(create1.body.address.recipientPhone).toBe('0912345001');
      const addr1Id = create1.body.address.id as string;

      // Create 2nd through 10th addresses
      const extraIds: string[] = [];
      for (let i = 2; i <= 10; i++) {
        const res = await request(app)
          .post('/api/account/addresses')
          .set('Authorization', `Bearer ${owner.token}`)
          .send({
            recipientName: `Người Nhận ${i}`,
            recipientPhone: `09123450${String(i).padStart(2, '0')}`,
            province: 'Đà Nẵng',
            addressDetail: `${i * 10} Nguyễn Văn Linh, Hải Châu`,
            label: i === 2 ? 'Văn phòng' : 'Khác',
          });
        expect(res.status).toBe(201);
        expect(res.body.address.isDefault).toBe(false);
        extraIds.push(res.body.address.id as string);
      }

      // TC98: 11th address rejected with 400 ADDRESS_LIMIT_EXCEEDED
      const create11 = await request(app)
        .post('/api/account/addresses')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          recipientName: 'Người Nhận 11',
          recipientPhone: '0912345011',
          province: 'Hà Nội',
          addressDetail: '110 Phố Huế, Hai Bà Trưng',
        });
      expect(create11.status).toBe(400);
      expect(create11.body.error.code).toBe('ADDRESS_LIMIT_EXCEEDED');

      // TC101: Stranger cannot update/default/delete owner's address
      const strangerPatch = await request(app)
        .patch(`/api/account/addresses/${addr1Id}`)
        .set('Authorization', `Bearer ${stranger.token}`)
        .send({ recipientName: 'Hacked Name' });
      expect(strangerPatch.status).toBe(403);

      const strangerDel = await request(app)
        .delete(`/api/account/addresses/${addr1Id}`)
        .set('Authorization', `Bearer ${stranger.token}`);
      expect(strangerDel.status).toBe(403);

      // TC99: Two concurrent default swaps -> strictly 1 default remains
      const addr2Id = extraIds[0]!;
      const addr3Id = extraIds[1]!;
      const [swapA, swapB] = await Promise.all([
        request(app)
          .patch(`/api/account/addresses/${addr2Id}/default`)
          .set('Authorization', `Bearer ${owner.token}`),
        request(app)
          .patch(`/api/account/addresses/${addr3Id}/default`)
          .set('Authorization', `Bearer ${owner.token}`),
      ]);
      expect(swapA.status).toBe(200);
      expect(swapB.status).toBe(200);

      const defaultsAfterSwap = await testPrisma.userAddress.findMany({
        where: { userId: owner.userId, isDefault: true },
      });
      expect(defaultsAfterSwap).toHaveLength(1);

      // TC100: Deleting the current default promotes the most recently updated remaining address
      const currentDefaultId = defaultsAfterSwap[0]!.id;
      const touchCandidateId = currentDefaultId === addr1Id ? addr2Id : addr1Id;
      await request(app)
        .patch(`/api/account/addresses/${touchCandidateId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ label: 'Ưu tiên mới nhất' });

      const delDefaultRes = await request(app)
        .delete(`/api/account/addresses/${currentDefaultId}`)
        .set('Authorization', `Bearer ${owner.token}`);
      expect(delDefaultRes.status).toBe(200);
      expect(delDefaultRes.body.promotedDefaultId).toBe(touchCandidateId);

      const listAfterDelete = await request(app)
        .get('/api/account/addresses')
        .set('Authorization', `Bearer ${owner.token}`);
      expect(listAfterDelete.status).toBe(200);
      expect(listAfterDelete.body.total).toBe(9);
      expect(listAfterDelete.body.items[0].id).toBe(touchCandidateId);
      expect(listAfterDelete.body.items[0].isDefault).toBe(true);

      // TC103 & TC104: Order snapshot immutability + saveAddress opt-in only
      const prod = await testPrisma.product.findUniqueOrThrow({
        where: { slug: 'bong-tay-trang-cotton-huu-co-3-lop' },
      });

      // Order with saveAddress: false does NOT add new address
      const orderNoSave = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${owner.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          mode: 'buy-now',
          customerName: 'Snapshot Immutable Name',
          customerPhone: '0988777666',
          province: 'Cần Thơ',
          addressDetail: '99 Đường 30/4, Ninh Kiều',
          paymentMethod: 'COD',
          saveAddress: false,
          items: [{ productId: prod.id, variantId: null, quantity: 1 }],
        });
      expect(orderNoSave.status).toBe(201);
      expect(
        await testPrisma.userAddress.count({ where: { userId: owner.userId } }),
      ).toBe(9);

      // Order with saveAddress: true adds 10th address (since 9 < 10)
      const orderWithSave = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${owner.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          mode: 'buy-now',
          customerName: 'Snapshot Immutable Name',
          customerPhone: '0988777666',
          province: 'Cần Thơ',
          addressDetail: '99 Đường 30/4, Ninh Kiều',
          paymentMethod: 'COD',
          saveAddress: true,
          addressLabel: 'Chi nhánh Cần Thơ',
          items: [{ productId: prod.id, variantId: null, quantity: 1 }],
        });
      expect(orderWithSave.status).toBe(201);
      expect(
        await testPrisma.userAddress.count({ where: { userId: owner.userId } }),
      ).toBe(10);

      // Duplicate order with same address & saveAddress: true does NOT fail or duplicate
      const orderWithDupSave = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${owner.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          mode: 'buy-now',
          customerName: 'Snapshot Immutable Name',
          customerPhone: '0988777666',
          province: 'Cần Thơ',
          addressDetail: '99 Đường 30/4, Ninh Kiều',
          paymentMethod: 'COD',
          saveAddress: true,
          items: [{ productId: prod.id, variantId: null, quantity: 1 }],
        });
      expect(orderWithDupSave.status).toBe(201);
      expect(
        await testPrisma.userAddress.count({ where: { userId: owner.userId } }),
      ).toBe(10);

      // Delete the saved address -> historical order snapshot stays intact (TC103)
      const savedAddr = await testPrisma.userAddress.findFirstOrThrow({
        where: { userId: owner.userId, label: 'Chi nhánh Cần Thơ' },
      });
      await request(app)
        .delete(`/api/account/addresses/${savedAddr.id}`)
        .set('Authorization', `Bearer ${owner.token}`);

      const historicalDetail = await request(app)
        .get(`/api/account/orders/${orderWithSave.body.order.orderCode}`)
        .set('Authorization', `Bearer ${owner.token}`);
      expect(historicalDetail.status).toBe(200);
      expect(historicalDetail.body.order.customerName).toBe('Snapshot Immutable Name');
      expect(historicalDetail.body.order.addressDetail).toBe('99 Đường 30/4, Ninh Kiều');

      // TC105: Guest Checkout works normally even with saveAddress: true
      const guestOrder = await request(app)
        .post('/api/orders')
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          mode: 'buy-now',
          customerName: 'Khách Vãng Lai',
          customerPhone: '0933444555',
          province: 'Hải Phòng',
          addressDetail: '55 Lạch Tray, Ngô Quyền',
          paymentMethod: 'COD',
          saveAddress: true,
          items: [{ productId: prod.id, variantId: null, quantity: 1 }],
        });
      expect(guestOrder.status).toBe(201);
      expect(guestOrder.body.order.userId).toBeNull();
    });
  },
);
