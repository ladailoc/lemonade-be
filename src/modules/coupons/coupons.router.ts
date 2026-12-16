import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error-handler';
import { optionalAuth } from '../../middleware/jwt-auth';
import { validateBody } from '../../middleware/validate';
import { computeOrderPricing, computeShippingFee } from '../orders/pricing';
import { getDbNow } from '../payments/payment-expiration.service';

export const couponsRouter = Router();

const ValidateCouponSchema = z
  .object({
    code: z.string().trim().min(1, 'Vui lòng nhập mã giảm giá.').max(40),
    subtotal: z.number().int().positive('Tạm tính phải lớn hơn 0đ.'),
  })
  .strict();

couponsRouter.get('/public', optionalAuth, async (req, res) => {
  const dbNow = await getDbNow(prisma);

  const coupons = await prisma.coupon.findMany({
    where: {
      isActive: true,
      isPublic: true,
      startsAt: { lte: dbNow },
      expiresAt: { gte: dbNow },
    },
    orderBy: [{ minOrderAmount: 'asc' }, { discountValue: 'desc' }],
  });

  const available = coupons.filter((c) => c.usedCount < c.usageLimit);

  let userRedemptionCounts = new Map<string, number>();
  let userPriorOrdersCount = 0;

  if (req.user) {
    const [redemptions, priorCount] = await Promise.all([
      prisma.couponRedemption.groupBy({
        by: ['couponId'],
        where: {
          userId: req.user.id,
          status: { in: ['RESERVED', 'REDEEMED'] },
          couponId: { in: available.map((c) => c.id) },
        },
        _count: { _all: true },
      }),
      prisma.order.count({
        where: {
          userId: req.user.id,
          orderStatus: { not: 'CANCELLED' },
        },
      }),
    ]);

    userRedemptionCounts = new Map(
      redemptions.map((r) => [r.couponId, r._count._all]),
    );
    userPriorOrdersCount = priorCount;
  }

  res.status(200).json({
    items: available.map((c) => {
      const usedByUserCount = req.user ? (userRedemptionCounts.get(c.id) ?? 0) : 0;
      const isExhaustedForUser = Boolean(req.user && usedByUserCount >= c.perUserLimit);
      const blockedByFirstOrder = Boolean(
        req.user && c.firstOrderOnly && userPriorOrdersCount > 0,
      );
      const requiresLogin = Boolean((c.memberOnly || c.firstOrderOnly) && !req.user);

      return {
        id: c.id,
        code: c.code,
        name: c.name,
        description: c.description,
        discountType: c.discountType,
        discountValue: c.discountValue,
        maxDiscountAmount: c.maxDiscountAmount,
        minOrderAmount: c.minOrderAmount,
        remainingCount: Math.max(0, c.usageLimit - c.usedCount),
        perUserLimit: c.perUserLimit,
        memberOnly: c.memberOnly,
        firstOrderOnly: c.firstOrderOnly,
        startsAt: c.startsAt.toISOString(),
        expiresAt: c.expiresAt.toISOString(),
        usedByUserCount,
        isExhaustedForUser,
        eligibleForUser: !requiresLogin && !isExhaustedForUser && !blockedByFirstOrder,
      };
    }),
    serverTime: dbNow.toISOString(),
  });
});

couponsRouter.post(
  '/validate',
  optionalAuth,
  validateBody(ValidateCouponSchema),
  async (req, res) => {
    const body = req.body as z.infer<typeof ValidateCouponSchema>;
    const normalizedCode = body.code.trim().toUpperCase();
    const dbNow = await getDbNow(prisma);

    const coupon = await prisma.coupon.findUnique({
      where: { code: normalizedCode },
    });

    if (!coupon) {
      throw new AppError(404, 'COUPON_NOT_FOUND', 'Mã giảm giá không tồn tại.');
    }

    if (!coupon.isActive) {
      throw new AppError(400, 'COUPON_INACTIVE', 'Mã giảm giá hiện đã ngừng áp dụng.');
    }

    if (dbNow < coupon.startsAt || dbNow > coupon.expiresAt) {
      throw new AppError(
        400,
        'COUPON_EXPIRED',
        'Mã giảm giá đã hết hạn hoặc chưa đến thời gian áp dụng.',
      );
    }

    if (coupon.usedCount >= coupon.usageLimit) {
      throw new AppError(409, 'COUPON_EXHAUSTED', 'Mã giảm giá đã hết lượt sử dụng.');
    }

    if ((coupon.memberOnly || coupon.firstOrderOnly) && !req.user) {
      throw new AppError(
        401,
        'COUPON_REQUIRES_LOGIN',
        'Mã giảm giá này chỉ dành cho thành viên đã đăng nhập.',
      );
    }

    if (req.user) {
      const userRedemptionCount = await prisma.couponRedemption.count({
        where: {
          couponId: coupon.id,
          userId: req.user.id,
          status: { in: ['RESERVED', 'REDEEMED'] },
        },
      });
      if (userRedemptionCount >= coupon.perUserLimit) {
        throw new AppError(
          409,
          'COUPON_USER_LIMIT_REACHED',
          'Bạn đã sử dụng hết lượt cho mã giảm giá này.',
        );
      }

      if (coupon.firstOrderOnly) {
        const priorOrdersCount = await prisma.order.count({
          where: {
            userId: req.user.id,
            orderStatus: { not: 'CANCELLED' },
          },
        });
        if (priorOrdersCount > 0) {
          throw new AppError(
            409,
            'COUPON_FIRST_ORDER_ONLY',
            'Mã giảm giá này chỉ áp dụng cho đơn hàng đầu tiên.',
          );
        }
      }
    }

    if (body.subtotal < coupon.minOrderAmount) {
      throw new AppError(
        400,
        'COUPON_MIN_ORDER_NOT_MET',
        `Đơn hàng tối thiểu ${coupon.minOrderAmount.toLocaleString('vi-VN')}đ để áp dụng mã này.`,
      );
    }

    if (coupon.discountType === 'SHIPPING' && computeShippingFee(body.subtotal) === 0) {
      throw new AppError(
        400,
        'COUPON_SHIPPING_ALREADY_FREE',
        'Đơn hàng đã đạt mức miễn phí vận chuyển nên không cần áp dụng mã miễn phí ship.',
      );
    }

    const pricingPreview = computeOrderPricing(
      [{ unitPrice: body.subtotal, quantity: 1 }],
      {
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        maxDiscountAmount: coupon.maxDiscountAmount,
      },
    );

    res.status(200).json({
      valid: true,
      coupon: {
        id: coupon.id,
        code: coupon.code,
        name: coupon.name,
        description: coupon.description,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        maxDiscountAmount: coupon.maxDiscountAmount,
        minOrderAmount: coupon.minOrderAmount,
        memberOnly: coupon.memberOnly,
        firstOrderOnly: coupon.firstOrderOnly,
        expiresAt: coupon.expiresAt.toISOString(),
      },
      pricingPreview,
    });
  },
);
