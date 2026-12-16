import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { seedDatabase } from '../../prisma/seed';

const testDbUrl = process.env.DATABASE_URL_TEST || process.env.DATABASE_URL;

describe.skipIf(!testDbUrl)(
  'V4.1 Phase 12 Integration: Hybrid Chat (LEMONADE. Care)',
  () => {
    let prisma: PrismaClient;
    let app: Express;

    let customerToken: string;
    let otherCustomerToken: string;
    let adminToken: string;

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

      const passwordHash = await bcrypt.hash('TestPass@123', 10);
      await prisma.user.upsert({
        where: { email: 'v41-chata@lemonade.local' },
        update: { passwordHash, isActive: true, role: 'CUSTOMER' },
        create: {
          email: 'v41-chata@lemonade.local',
          passwordHash,
          fullName: 'Chat Tester A',
          role: 'CUSTOMER',
        },
      });
      await prisma.user.upsert({
        where: { email: 'v41-chatb@lemonade.local' },
        update: { passwordHash, isActive: true, role: 'CUSTOMER' },
        create: {
          email: 'v41-chatb@lemonade.local',
          passwordHash,
          fullName: 'Chat Tester B',
          role: 'CUSTOMER',
        },
      });

      const loginA = await request(app)
        .post('/api/auth/login')
        .send({ email: 'v41-chata@lemonade.local', password: 'TestPass@123' });
      customerToken = loginA.body.accessToken;

      const loginB = await request(app)
        .post('/api/auth/login')
        .send({ email: 'v41-chatb@lemonade.local', password: 'TestPass@123' });
      otherCustomerToken = loginB.body.accessToken;

      const adminEmail = process.env.ADMIN_SEED_EMAIL || 'admin-demo@lemonade.local';
      const adminPass = process.env.ADMIN_SEED_PASSWORD || 'AdminDemo@2026!';
      const loginAdmin = await request(app)
        .post('/api/auth/login')
        .send({ email: adminEmail, password: adminPass });
      adminToken = loginAdmin.body.accessToken;
    });

    afterAll(async () => {
      await prisma.$disconnect();
    });

    it('TC132-TC141, TC97: FAQ, Guest & Customer chat isolation, idempotency, cursor polling, Admin reply -> Notification & reopen', async () => {
      // TC132: FAQ endpoint returns 8 seeded topics without creating DB conversation
      const countBeforeFaq = await prisma.conversation.count();
      const faqRes = await request(app).get('/api/chat/faqs');
      expect(faqRes.status).toBe(200);
      expect(faqRes.body.items).toHaveLength(8);
      expect(await prisma.conversation.count()).toBe(countBeforeFaq);

      // TC133: Guest creates conversation -> receives guestChatToken
      const guestCreate = await request(app).post('/api/chat/conversations').send({
        subject: 'Tư vấn chọn màu son',
        initialMessage: 'Xin chào, mình muốn hỏi về màu son kem lì.',
        clientMessageId: '11111111-1111-4111-8111-111111111111',
        guestDisplayName: 'Khách A',
      });
      expect(guestCreate.status).toBe(201);
      expect(guestCreate.body.guestChatToken).toBeTruthy();
      expect(guestCreate.body.conversation.status).toBe('WAITING_SUPPORT');
      expect(guestCreate.body.initialMessage.senderType).toBe('GUEST');

      const guestConvId = guestCreate.body.conversation.id;
      const guestToken = guestCreate.body.guestChatToken;

      // Token in query rejected (BR-CHAT-02)
      const tokenInQuery = await request(app).get(
        `/api/chat/conversations/${guestConvId}/messages?token=${guestToken}`,
      );
      expect(tokenInQuery.status).toBe(401);

      // TC135: Wrong guest token / other customer blocked
      const wrongGuest = await request(app)
        .get(`/api/chat/conversations/${guestConvId}/messages`)
        .set('X-Chat-Token', 'wrong-token-0000000000000000');
      expect(wrongGuest.status).toBe(403);

      const otherUserTry = await request(app)
        .get(`/api/chat/conversations/${guestConvId}/messages`)
        .set('Authorization', `Bearer ${otherCustomerToken}`);
      expect(otherUserTry.status).toBe(403);

      // TC137: Idempotent clientMessageId returns 200 without duplicating message
      const dupClientMsgId = '22222222-2222-4222-8222-222222222222';
      const send1 = await request(app)
        .post(`/api/chat/conversations/${guestConvId}/messages`)
        .set('X-Chat-Token', guestToken)
        .send({ content: 'Mình thích tone cam đào <script>alert(1)</script>', clientMessageId: dupClientMsgId });
      expect(send1.status).toBe(201);

      const send2 = await request(app)
        .post(`/api/chat/conversations/${guestConvId}/messages`)
        .set('X-Chat-Token', guestToken)
        .send({ content: 'Mình thích tone cam đào <script>alert(1)</script>', clientMessageId: dupClientMsgId });
      expect(send2.status).toBe(200);
      expect(send2.body.message.id).toBe(send1.body.message.id);

      // TC134, TC138, TC97: Customer conversation + Admin reply transitions WAITING_SUPPORT -> OPEN + creates CHAT Notification
      const custCreate = await request(app)
        .post('/api/chat/conversations')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          subject: 'Hỏi về đơn hàng của tôi',
          initialMessage: 'Cho mình hỏi đơn vừa đặt bao lâu giao ạ?',
          clientMessageId: '33333333-3333-4333-8333-333333333333',
        });
      expect(custCreate.status).toBe(201);
      const custConvId = custCreate.body.conversation.id;

      const admReply = await request(app)
        .post(`/api/admin/chat/conversations/${custConvId}/reply`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          content: 'Chào bạn, đơn sẽ được xác nhận trong ngày nhé!',
          clientMessageId: '44444444-4444-4444-8444-444444444444',
        });
      expect(admReply.status).toBe(201);
      expect(admReply.body.conversation.status).toBe('OPEN');
      expect(admReply.body.message.senderType).toBe('ADMIN');

      // Check Customer received CHAT notification (TC97) & unreadCount = 1 in conversation
      const notiRes = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(notiRes.body.items.some((n: { type: string }) => n.type === 'CHAT')).toBe(true);

      const custMsgs = await request(app)
        .get(`/api/chat/conversations/${custConvId}/messages`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(custMsgs.status).toBe(200);
      expect(custMsgs.body.unreadCount).toBe(1);

      // TC140: Mark read clears unreadCount
      const markRead = await request(app)
        .patch(`/api/chat/conversations/${custConvId}/read`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({});
      expect(markRead.status).toBe(200);
      expect(markRead.body.unreadCount).toBe(0);

      // Cursor fetch afterCursor returns strictly newer messages
      const cursor = custMsgs.body.nextCursor;
      const emptyDelta = await request(app)
        .get(`/api/chat/conversations/${custConvId}/messages?afterCursor=${encodeURIComponent(cursor)}`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(emptyDelta.body.messages).toHaveLength(0);

      // TC139: Admin marks RESOLVED, Customer closes -> CLOSED, Customer follow-up reopens -> WAITING_SUPPORT
      const resolveRes = await request(app)
        .patch(`/api/admin/chat/conversations/${custConvId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'RESOLVED' });
      expect(resolveRes.body.conversation.status).toBe('RESOLVED');

      const closeRes = await request(app)
        .post(`/api/chat/conversations/${custConvId}/close`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({});
      expect(closeRes.body.conversation.status).toBe('CLOSED');

      const reopenRes = await request(app)
        .post(`/api/chat/conversations/${custConvId}/messages`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          content: 'Mình cần hỏi thêm một câu nữa ạ.',
          clientMessageId: '55555555-5555-4555-8555-555555555555',
        });
      expect(reopenRes.status).toBe(201);
      expect(reopenRes.body.conversation.status).toBe('WAITING_SUPPORT');
    });
  },
);
