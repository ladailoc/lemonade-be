import type { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { sendErrorResponse } from './error-handler';

function shouldSkipRateLimit(): boolean {
  return process.env.NODE_ENV === 'test' && process.env.ENABLE_RATE_LIMIT_IN_TEST !== 'true';
}

function createLimiter(windowMs: number, max: number, message: string) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: shouldSkipRateLimit,
    handler: (_req: Request, res: Response) => {
      sendErrorResponse(res, 429, 'RATE_LIMIT_EXCEEDED', message);
    },
  });
}

export const authLimiter = createLimiter(
  15 * 60 * 1000,
  10,
  'Bạn đã thực hiện quá nhiều yêu cầu xác thực. Vui lòng thử lại sau 15 phút.',
);

export const createOrderLimiter = createLimiter(
  60 * 1000,
  10,
  'Bạn thao tác đặt hàng quá nhanh. Vui lòng thử lại sau 1 phút.',
);

export const trackOrderLimiter = createLimiter(
  5 * 60 * 1000,
  10,
  'Bạn đã tra cứu đơn hàng quá nhiều lần. Vui lòng thử lại sau 5 phút.',
);

export const simulatorLimiter = createLimiter(
  60 * 1000,
  20,
  'Vượt quá giới hạn gọi mô phỏng thanh toán. Vui lòng thử lại sau 1 phút.',
);

export const contactLimiter = createLimiter(
  5 * 60 * 1000,
  5,
  'Bạn đã gửi liên hệ quá nhiều lần. Vui lòng thử lại sau 5 phút.',
);

export const newsletterLimiter = createLimiter(
  5 * 60 * 1000,
  5,
  'Bạn đã đăng ký bản tin quá nhiều lần. Vui lòng thử lại sau 5 phút.',
);

export const reviewCreateLimiter = createLimiter(
  15 * 60 * 1000,
  10,
  'Bạn đã gửi đánh giá quá nhiều lần. Vui lòng thử lại sau 15 phút.',
);

export const chatConversationLimiter = createLimiter(
  15 * 60 * 1000,
  10,
  'Bạn đã tạo quá nhiều phiên hỗ trợ. Vui lòng thử lại sau ít phút.',
);

export const chatMessageLimiter = createLimiter(
  60 * 1000,
  20,
  'Bạn gửi tin nhắn quá nhanh. Vui lòng chờ giây lát.',
);

export const generalApiLimiter = createLimiter(
  60 * 1000,
  120,
  'Quá nhiều yêu cầu tới hệ thống. Vui lòng thử lại sau giây lát.',
);
