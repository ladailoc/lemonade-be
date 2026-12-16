import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { SITE_CONFIG } from '../../config/site-config';
import {
  rejectTokenInQuery,
  requireIdempotencyKey,
  requireOrderAccess,
  setNoStoreHeaders,
} from '../../middleware/auth-tokens';
import { optionalAuth } from '../../middleware/jwt-auth';
import { createOrderLimiter, trackOrderLimiter } from '../../middleware/rate-limit';
import { validateBody } from '../../middleware/validate';
import { cancelOrderByCustomer } from './order-status.service';
import { previewOrderReorder } from './reorder.service';
import {
  createOrder,
  getOrderDetails,
  getOrderHistorySummaries,
  retryOrderPayment,
  trackOrder,
  trackOrdersByPhone,
} from './orders.service';

export const ordersRouter = Router();

const CreateOrderItemSchema = z
  .object({
    productId: z.string().uuid('productId phải là UUID hợp lệ.'),
    variantId: z.string().uuid('variantId phải là UUID hợp lệ.').nullable().optional(),
    quantity: z
      .number()
      .int()
      .min(1, 'Số lượng tối thiểu là 1.')
      .max(SITE_CONFIG.limits.maxLineQuantity),
  })
  .strict();

const CreateOrderBodySchema = z
  .object({
    mode: z.enum(['cart', 'buy-now']).default('cart'),
    customerName: z.string().trim().min(2, 'Họ tên phải từ 2 ký tự.').max(100),
    customerPhone: z.string().trim().min(9).max(25),
    customerEmail: z
      .union([z.string().trim().email('Email không hợp lệ.').max(160), z.literal('')])
      .optional()
      .transform((val) => (val === '' ? undefined : val)),
    province: z.string().trim().min(2, 'Vui lòng chọn Tỉnh/Thành phố.').max(100),
    addressDetail: z
      .string()
      .trim()
      .min(5, 'Địa chỉ chi tiết phải từ 5 ký tự.')
      .max(255),
    note: z.string().trim().max(500).nullable().optional(),
    paymentMethod: z.enum(['COD', 'BANK_TRANSFER']),
    items: z
      .array(CreateOrderItemSchema)
      .min(1, 'Đơn hàng phải có ít nhất 1 sản phẩm.')
      .max(SITE_CONFIG.limits.maxOrderItems),
    couponCode: z
      .union([z.string().trim().min(1).max(40), z.literal('')])
      .nullable()
      .optional()
      .transform((val) => (val === '' ? null : val)),
    saveAddress: z.boolean().optional(),
    addressLabel: z.string().trim().min(1).max(40).optional(),
    agreedSubtotal: z.number().int().min(0).optional(),
    agreedTotal: z.number().int().min(0).optional(),
  })
  .strict();

const TrackOrderBodySchema = z
  .object({
    orderCode: z.string().trim().min(5, 'Mã đơn hàng không hợp lệ.').max(32),
    phone: z
      .union([z.string().trim().min(9, 'Số điện thoại không hợp lệ.').max(25), z.literal('')])
      .optional()
      .transform((val) => (val === '' ? undefined : val)),
  })
  .strict();

const TrackByPhoneBodySchema = z
  .object({
    phone: z.string().trim().min(9, 'Số điện thoại không hợp lệ.').max(25),
  })
  .strict();

const HistorySummaryBodySchema = z
  .object({
    orderCodes: z.array(z.string().trim().min(5).max(32)).max(20),
  })
  .strict();

const CancelOrderBodySchema = z
  .object({
    reason: z.string().trim().max(255).optional(),
  })
  .strict()
  .optional();

ordersRouter.use(setNoStoreHeaders);
ordersRouter.use(rejectTokenInQuery);

ordersRouter.post(
  '/',
  createOrderLimiter,
  requireIdempotencyKey,
  optionalAuth,
  validateBody(CreateOrderBodySchema),
  async (req, res) => {
    const idempotencyKey = res.locals.idempotencyKey as string;
    const input = req.body as z.infer<typeof CreateOrderBodySchema>;

    const result = await createOrder(prisma, {
      idempotencyKey,
      input,
      userId: req.user?.id ?? null,
    });

    res.status(result.statusCode).json(result.body);
  },
);

ordersRouter.post(
  '/track',
  trackOrderLimiter,
  validateBody(TrackOrderBodySchema),
  async (req, res) => {
    const body = req.body as z.infer<typeof TrackOrderBodySchema>;
    const result = await trackOrder(prisma, body);
    res.status(200).json(result);
  },
);

ordersRouter.post(
  '/track-by-phone',
  trackOrderLimiter,
  validateBody(TrackByPhoneBodySchema),
  async (req, res) => {
    const body = req.body as z.infer<typeof TrackByPhoneBodySchema>;
    const result = await trackOrdersByPhone(prisma, body);
    res.status(200).json(result);
  },
);

ordersRouter.post(
  '/history-summary',
  validateBody(HistorySummaryBodySchema),
  async (req, res) => {
    const body = req.body as z.infer<typeof HistorySummaryBodySchema>;
    const result = await getOrderHistorySummaries(prisma, body);
    res.status(200).json(result);
  },
);

ordersRouter.get('/:orderCode', requireOrderAccess, async (req, res) => {
  const tokenHash = res.locals.orderTokenHash as string | undefined;
  const orderCode = req.params.orderCode ?? '';
  const result = await getOrderDetails(prisma, {
    orderCode,
    tokenHash,
    userId: req.user?.id,
  });
  res.status(200).json(result);
});

ordersRouter.post(
  '/:orderCode/cancel',
  requireOrderAccess,
  validateBody(CancelOrderBodySchema),
  async (req, res) => {
    const tokenHash = res.locals.orderTokenHash as string | undefined;
    const orderCode = req.params.orderCode ?? '';
    const body = (req.body as z.infer<typeof CancelOrderBodySchema>) ?? {};

    const result = await cancelOrderByCustomer(prisma, {
      orderCode,
      tokenHash,
      userId: req.user?.id,
      reason: body?.reason,
    });

    res.status(200).json(result);
  },
);

ordersRouter.post('/:orderCode/payments/retry', requireOrderAccess, async (req, res) => {
  const tokenHash = res.locals.orderTokenHash as string | undefined;
  const orderCode = req.params.orderCode ?? '';
  const result = await retryOrderPayment(prisma, {
    orderCode,
    tokenHash,
    userId: req.user?.id,
  });
  res.status(201).json(result);
});

ordersRouter.post('/:orderCode/reorder-preview', requireOrderAccess, async (req, res) => {
  const tokenHash = res.locals.orderTokenHash as string | undefined;
  const orderCode = req.params.orderCode ?? '';
  const result = await previewOrderReorder(prisma, {
    orderCode,
    tokenHash,
    userId: req.user?.id,
  });
  res.status(200).json(result);
});
