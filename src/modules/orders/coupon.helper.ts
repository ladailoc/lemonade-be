import type { CouponRedemptionStatus, DiscountType, Prisma } from '@prisma/client';
import { AppError } from '../../middleware/error-handler';
import { computeShippingFee } from './pricing';

export interface LockedCouponRow {
  id: string;
  code: string;
  name: string;
  discount_type: DiscountType;
  discount_value: number;
  max_discount_amount: number | null;
  min_order_amount: number;
  usage_limit: number;
  used_count: number;
  per_user_limit: number;
  is_public: boolean;
  member_only: boolean;
  first_order_only: boolean;
  is_active: boolean;
  starts_at: Date;
  expires_at: Date;
}

interface LockedCouponRedemptionRow {
  id: string;
  coupon_id: string;
}

/**
 * Locks the User row (if authenticated) before Orders/Coupons to prevent concurrent
 * perUserLimit / firstOrderOnly / default-address race conditions.
 */
export async function lockUserForCouponCheck(
  tx: Prisma.TransactionClient,
  userId: string | null | undefined,
): Promise<void> {
  if (!userId) return;
  await tx.$queryRaw`
    SELECT id FROM users
    WHERE id = ${userId}::uuid
    FOR UPDATE
  `;
}

/**
 * Locks Coupon row FOR UPDATE and checks non-subtotal eligibility rules
 * so Coupons are always locked BEFORE Products/Variants in canonical lock order.
 */
export async function lockAndValidateCouponEligibility(
  tx: Prisma.TransactionClient,
  params: {
    codeOrId: { code: string } | { id: string };
    userId: string | null;
    dbNow: Date;
    excludeOrderId?: string;
    isRetry?: boolean;
  },
): Promise<LockedCouponRow> {
  const rows =
    'code' in params.codeOrId
      ? await tx.$queryRaw<LockedCouponRow[]>`
          SELECT id, code, name, discount_type, discount_value, max_discount_amount,
                 min_order_amount, usage_limit, used_count, per_user_limit,
                 is_public, member_only, first_order_only, is_active, starts_at, expires_at
          FROM coupons
          WHERE UPPER(code) = ${params.codeOrId.code.trim().toUpperCase()}
          FOR UPDATE
        `
      : await tx.$queryRaw<LockedCouponRow[]>`
          SELECT id, code, name, discount_type, discount_value, max_discount_amount,
                 min_order_amount, usage_limit, used_count, per_user_limit,
                 is_public, member_only, first_order_only, is_active, starts_at, expires_at
          FROM coupons
          WHERE id = ${params.codeOrId.id}::uuid
          FOR UPDATE
        `;

  const coupon = rows[0];
  if (!coupon) {
    throw new AppError(
      params.isRetry ? 409 : 404,
      params.isRetry ? 'COUPON_UNAVAILABLE_FOR_RETRY' : 'COUPON_NOT_FOUND',
      'Mã giảm giá không tồn tại.',
    );
  }

  if (!coupon.is_active) {
    throw new AppError(
      params.isRetry ? 409 : 400,
      params.isRetry ? 'COUPON_UNAVAILABLE_FOR_RETRY' : 'COUPON_INACTIVE',
      'Mã giảm giá hiện đã ngừng áp dụng.',
    );
  }

  if (params.dbNow < new Date(coupon.starts_at) || params.dbNow > new Date(coupon.expires_at)) {
    throw new AppError(
      params.isRetry ? 409 : 400,
      params.isRetry ? 'COUPON_UNAVAILABLE_FOR_RETRY' : 'COUPON_EXPIRED',
      'Mã giảm giá đã hết hạn hoặc chưa đến thời gian áp dụng.',
    );
  }

  if (coupon.used_count >= coupon.usage_limit) {
    throw new AppError(
      409,
      params.isRetry ? 'COUPON_UNAVAILABLE_FOR_RETRY' : 'COUPON_EXHAUSTED',
      'Mã giảm giá đã hết lượt sử dụng.',
    );
  }

  if ((coupon.member_only || coupon.first_order_only) && !params.userId) {
    throw new AppError(
      401,
      'COUPON_REQUIRES_LOGIN',
      'Mã giảm giá này chỉ dành cho thành viên đã đăng nhập.',
    );
  }

  if (params.userId) {
    const userRedemptionCount = await tx.couponRedemption.count({
      where: {
        couponId: coupon.id,
        userId: params.userId,
        status: { in: ['RESERVED', 'REDEEMED'] },
        ...(params.excludeOrderId ? { orderId: { not: params.excludeOrderId } } : {}),
      },
    });

    if (userRedemptionCount >= coupon.per_user_limit) {
      throw new AppError(
        409,
        params.isRetry ? 'COUPON_UNAVAILABLE_FOR_RETRY' : 'COUPON_USER_LIMIT_REACHED',
        'Bạn đã sử dụng hết lượt cho mã giảm giá này.',
      );
    }

    if (coupon.first_order_only) {
      const priorOrdersCount = await tx.order.count({
        where: {
          userId: params.userId,
          orderStatus: { not: 'CANCELLED' },
          ...(params.excludeOrderId ? { id: { not: params.excludeOrderId } } : {}),
        },
      });
      if (priorOrdersCount > 0) {
        throw new AppError(
          409,
          params.isRetry ? 'COUPON_UNAVAILABLE_FOR_RETRY' : 'COUPON_FIRST_ORDER_ONLY',
          'Mã giảm giá này chỉ áp dụng cho đơn hàng đầu tiên.',
        );
      }
    }
  }

  return coupon;
}

export function assertCouponSubtotalConstraints(
  coupon: LockedCouponRow,
  subtotal: number,
  isRetry = false,
): void {
  if (subtotal < coupon.min_order_amount) {
    throw new AppError(
      isRetry ? 409 : 400,
      isRetry ? 'COUPON_UNAVAILABLE_FOR_RETRY' : 'COUPON_MIN_ORDER_NOT_MET',
      `Đơn hàng tối thiểu ${coupon.min_order_amount.toLocaleString('vi-VN')}đ để áp dụng mã này.`,
    );
  }

  if (coupon.discount_type === 'SHIPPING' && computeShippingFee(subtotal) === 0) {
    throw new AppError(
      400,
      'COUPON_SHIPPING_ALREADY_FREE',
      'Đơn hàng đã đạt mức miễn phí vận chuyển nên không cần áp dụng mã miễn phí ship.',
    );
  }
}

/**
 * Releases active CouponRedemption rows for an order once and decrements Coupon.usedCount.
 * Respects canonical lock order: coupon_redemptions -> coupons.
 */
export async function releaseOrderCouponsOnce(
  tx: Prisma.TransactionClient,
  orderId: string,
  fromStatuses: CouponRedemptionStatus[],
  now: Date,
): Promise<number> {
  const statusStrings = fromStatuses as string[];

  const lockedRedemptions = await tx.$queryRaw<LockedCouponRedemptionRow[]>`
    SELECT id, coupon_id
    FROM coupon_redemptions
    WHERE order_id = ${orderId}::uuid
      AND status = ANY(${statusStrings}::"CouponRedemptionStatus"[])
    ORDER BY id ASC
    FOR UPDATE
  `;

  if (lockedRedemptions.length === 0) {
    return 0;
  }

  const redemptionIds = lockedRedemptions.map((r) => r.id);
  const couponIds = Array.from(new Set(lockedRedemptions.map((r) => r.coupon_id))).sort((a, b) =>
    a.localeCompare(b),
  );

  await tx.$queryRaw`
    SELECT id FROM coupons
    WHERE id = ANY(${couponIds}::uuid[])
    ORDER BY id ASC
    FOR UPDATE
  `;

  await tx.$executeRaw`
    UPDATE coupon_redemptions
    SET status = 'RELEASED'::"CouponRedemptionStatus",
        released_at = ${now},
        updated_at = ${now}
    WHERE id = ANY(${redemptionIds}::uuid[])
  `;

  for (const row of lockedRedemptions) {
    await tx.$executeRaw`
      UPDATE coupons
      SET used_count = GREATEST(0, used_count - 1),
          updated_at = ${now}
      WHERE id = ${row.coupon_id}::uuid
    `;
  }

  return lockedRedemptions.length;
}

export async function redeemOrderCouponsOnce(
  tx: Prisma.TransactionClient,
  orderId: string,
  now: Date,
): Promise<number> {
  const result = await tx.couponRedemption.updateMany({
    where: {
      orderId,
      status: 'RESERVED',
    },
    data: {
      status: 'REDEEMED',
      updatedAt: now,
    },
  });
  return result.count;
}
