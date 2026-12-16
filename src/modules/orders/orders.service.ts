import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import { SITE_CONFIG } from '../../config/site-config';
import {
  generateOrderAccessToken,
  generateOrderCode,
  generatePaymentCode,
  timingSafeEqualSecret,
} from '../../lib/crypto';
import { withPgTransactionRetry } from '../../lib/pg-retry';
import { AppError } from '../../middleware/error-handler';
import { getDbNow, lazyExpireOrderAttempts } from '../payments/payment-expiration.service';
import {
  assertCouponSubtotalConstraints,
  lockAndValidateCouponEligibility,
  lockUserForCouponCheck,
  type LockedCouponRow,
} from './coupon.helper';
import { buildOrderRequestHash } from './idempotency.service';
import { deductStockForLines, lockAndValidateOrderLines } from './inventory.service';
import { mergeOrderLineItems } from './line-items';
import { createNotificationOnce, recordOrderStatusHistory } from './order-history.helper';
import {
  maskAddress,
  maskCustomerName,
  maskPhone,
  tryNormalizeVietnamesePhone,
} from './phone';
import { computeOrderPricing } from './pricing';

export interface CreateOrderInput {
  mode: 'cart' | 'buy-now';
  customerName: string;
  customerPhone: string;
  customerEmail?: string | null;
  province: string;
  addressDetail: string;
  note?: string | null;
  paymentMethod: 'COD' | 'BANK_TRANSFER';
  items: Array<{
    productId: string;
    variantId?: string | null;
    quantity: number;
  }>;
  couponCode?: string | null;
  saveAddress?: boolean;
  addressLabel?: string;
  agreedSubtotal?: number;
  agreedTotal?: number;
}

interface LockedIdempotencyRow {
  id: string;
  request_hash: string;
  order_id: string | null;
  response_status: number;
  response_body: Prisma.JsonValue;
  expires_at: Date;
}

interface LockedOrderAuthRow {
  id: string;
  order_code: string;
  user_id: string | null;
  access_token_hash: string;
  access_token_expires_at: Date;
}

async function replayOrConflictIdempotency(
  tx: Prisma.TransactionClient,
  record: LockedIdempotencyRow,
  requestHash: string,
  userId: string | null,
  dbNow: Date,
) {
  if (record.request_hash !== requestHash) {
    throw new AppError(
      422,
      'IDEMPOTENCY_KEY_CONFLICT',
      'Idempotency-Key đã được sử dụng với nội dung đơn hàng khác.',
    );
  }

  const freshToken = generateOrderAccessToken();
  const tokenExpiresAt = new Date(
    dbNow.getTime() + SITE_CONFIG.payment.orderTokenTtlHours * 60 * 60 * 1000,
  );

  if (record.order_id) {
    const existingOrder = await tx.order.findUnique({
      where: { id: record.order_id },
      select: { id: true, userId: true },
    });

    if (existingOrder?.userId && existingOrder.userId !== userId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Bạn không có quyền truy cập lại bản ghi đặt hàng của tài khoản khác.',
      );
    }

    await tx.order.update({
      where: { id: record.order_id },
      data: {
        accessTokenHash: freshToken.tokenHash,
        accessTokenExpiresAt: tokenExpiresAt,
      },
    });
  }

  const cachedBody = record.response_body as Record<string, unknown>;
  return {
    statusCode: record.response_status,
    body: {
      ...cachedBody,
      orderAccessToken: freshToken.rawToken,
      tokenExpiresAt: tokenExpiresAt.toISOString(),
    },
  };
}

export async function createOrder(
  prisma: PrismaClient,
  params: {
    idempotencyKey: string;
    input: CreateOrderInput;
    userId?: string | null;
  },
) {
  const { idempotencyKey, input } = params;
  const userId = params.userId ?? null;
  const normalizedCouponCode = input.couponCode?.trim()
    ? input.couponCode.trim().toUpperCase()
    : null;

  const customerPhoneNormalized = tryNormalizeVietnamesePhone(input.customerPhone);
  if (!customerPhoneNormalized) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Số điện thoại không đúng định dạng Việt Nam (ví dụ: 0912345678).',
    );
  }

  const mergedLines = mergeOrderLineItems(input.items);

  const requestHash = buildOrderRequestHash({
    mode: input.mode,
    userId,
    couponCode: normalizedCouponCode,
    customerName: input.customerName,
    customerPhoneNormalized,
    customerEmail: input.customerEmail ?? null,
    province: input.province,
    addressDetail: input.addressDetail,
    note: input.note ?? null,
    paymentMethod: input.paymentMethod,
    items: mergedLines,
    agreedSubtotal: input.agreedSubtotal ?? null,
    agreedTotal: input.agreedTotal ?? null,
  });

  const executeTx = async () =>
    withPgTransactionRetry(prisma, async (tx) => {
      const dbNow = await getDbNow(tx);

      const existingRows = await tx.$queryRaw<LockedIdempotencyRow[]>`
        SELECT id, request_hash, order_id, response_status, response_body, expires_at
        FROM idempotency_records
        WHERE idempotency_key = ${idempotencyKey}
        FOR UPDATE
      `;

      const existing = existingRows[0];
      if (existing) {
        if (new Date(existing.expires_at) > dbNow) {
          return replayOrConflictIdempotency(tx, existing, requestHash, userId, dbNow);
        }
        await tx.idempotencyRecord.delete({ where: { id: existing.id } });
      }

      // Canonical Lock Order: users -> ... -> coupons -> products / product_variants (UUID ASC)
      if (userId && (normalizedCouponCode || input.saveAddress)) {
        await lockUserForCouponCheck(tx, userId);
      }

      let lockedCoupon: LockedCouponRow | null = null;
      if (normalizedCouponCode) {
        lockedCoupon = await lockAndValidateCouponEligibility(tx, {
          codeOrId: { code: normalizedCouponCode },
          userId,
          dbNow,
        });
      }

      const resolvedLines = await lockAndValidateOrderLines(tx, mergedLines, 'OUT_OF_STOCK');

      const lineSubtotal = resolvedLines.reduce((sum, line) => sum + line.lineTotal, 0);
      if (lockedCoupon) {
        assertCouponSubtotalConstraints(lockedCoupon, lineSubtotal);
      }

      const pricing = computeOrderPricing(
        resolvedLines.map((line) => ({ unitPrice: line.unitPrice, quantity: line.quantity })),
        lockedCoupon
          ? {
              discountType: lockedCoupon.discount_type,
              discountValue: lockedCoupon.discount_value,
              maxDiscountAmount: lockedCoupon.max_discount_amount,
            }
          : null,
      );

      if (pricing.totalAmount > SITE_CONFIG.limits.maxOrderAmount) {
        throw new AppError(
          422,
          'ORDER_AMOUNT_EXCEEDED',
          `Giá trị đơn hàng vượt quá giới hạn tối đa ${SITE_CONFIG.limits.maxOrderAmount.toLocaleString('vi-VN')}đ.`,
        );
      }

      if (
        (input.agreedSubtotal !== undefined && input.agreedSubtotal !== pricing.subtotal) ||
        (input.agreedTotal !== undefined && input.agreedTotal !== pricing.totalAmount)
      ) {
        throw new AppError(
          409,
          'PRICE_CHANGED',
          'Giá sản phẩm, mã giảm giá hoặc phí vận chuyển đã thay đổi. Vui lòng xác nhận lại trước khi đặt hàng.',
          { pricing },
        );
      }

      const isZeroTotal = pricing.totalAmount === 0;
      if (isZeroTotal && input.paymentMethod === 'BANK_TRANSFER') {
        throw new AppError(
          400,
          'ZERO_TOTAL_REQUIRES_NO_TRANSFER',
          'Đơn hàng có tổng thanh toán 0đ không cần chuyển khoản ngân hàng. Vui lòng chọn xác nhận trực tiếp (COD).',
        );
      }

      await deductStockForLines(tx, resolvedLines);

      const tokenPair = generateOrderAccessToken();
      const tokenExpiresAt = new Date(
        dbNow.getTime() + SITE_CONFIG.payment.orderTokenTtlHours * 60 * 60 * 1000,
      );
      const attemptExpiresAt = new Date(
        dbNow.getTime() + SITE_CONFIG.payment.attemptExpiryMinutes * 60 * 1000,
      );
      const idempotencyExpiresAt = new Date(
        dbNow.getTime() + SITE_CONFIG.payment.idempotencyTtlHours * 60 * 60 * 1000,
      );

      const isBankTransferPending = !isZeroTotal && input.paymentMethod === 'BANK_TRANSFER';
      const orderCode = generateOrderCode(dbNow);

      const order = await tx.order.create({
        data: {
          orderCode,
          userId,
          couponId: lockedCoupon ? lockedCoupon.id : null,
          couponCodeSnapshot: lockedCoupon ? lockedCoupon.code : null,
          couponTypeSnapshot: lockedCoupon ? lockedCoupon.discount_type : null,
          accessTokenHash: tokenPair.tokenHash,
          accessTokenExpiresAt: tokenExpiresAt,
          customerName: input.customerName.trim(),
          customerPhoneNormalized,
          customerEmail: input.customerEmail ? input.customerEmail.trim().toLowerCase() : null,
          province: input.province.trim(),
          addressDetail: input.addressDetail.trim(),
          note: input.note ? input.note.trim() : null,
          paymentMethod: input.paymentMethod,
          orderStatus: isBankTransferPending ? 'PENDING_PAYMENT' : 'PLACED',
          paymentStatus: isZeroTotal ? 'PAID' : isBankTransferPending ? 'PENDING' : 'UNPAID',
          subtotal: pricing.subtotal,
          discountAmount: pricing.discountAmount,
          productDiscountAmount: pricing.productDiscountAmount,
          shippingDiscountAmount: pricing.shippingDiscountAmount,
          shippingFee: pricing.finalShippingFee,
          totalAmount: pricing.totalAmount,
          createdAt: dbNow,
        },
        select: {
          id: true,
          orderCode: true,
          userId: true,
          couponCodeSnapshot: true,
          couponTypeSnapshot: true,
          orderStatus: true,
          paymentStatus: true,
          paymentMethod: true,
          subtotal: true,
          discountAmount: true,
          productDiscountAmount: true,
          shippingDiscountAmount: true,
          shippingFee: true,
          totalAmount: true,
          createdAt: true,
        },
      });

      if (lockedCoupon) {
        await tx.coupon.update({
          where: { id: lockedCoupon.id },
          data: {
            usedCount: { increment: 1 },
            updatedAt: dbNow,
          },
        });

        await tx.couponRedemption.create({
          data: {
            couponId: lockedCoupon.id,
            orderId: order.id,
            userId,
            status: isBankTransferPending ? 'RESERVED' : 'REDEEMED',
            discountApplied: pricing.discountAmount,
            createdAt: dbNow,
          },
        });
      }

      for (const line of resolvedLines) {
        const orderItem = await tx.orderItem.create({
          data: {
            orderId: order.id,
            productId: line.productId,
            variantId: line.variantId,
            productNameSnapshot: line.productNameSnapshot,
            variantNameSnapshot: line.variantNameSnapshot,
            skuSnapshot: line.skuSnapshot,
            thumbnailUrlSnapshot: line.thumbnailUrlSnapshot,
            unitPriceSnapshot: line.unitPrice,
            quantity: line.quantity,
            lineTotal: line.lineTotal,
          },
          select: { id: true },
        });

        await tx.inventoryReservation.create({
          data: {
            orderId: order.id,
            orderItemId: orderItem.id,
            productId: line.productId,
            variantId: line.variantId,
            quantity: line.quantity,
            status: isBankTransferPending ? 'HELD' : 'COMMITTED',
            expiresAt: isBankTransferPending ? attemptExpiresAt : null,
          },
        });
      }

      let paymentAttempt: {
        id: string;
        paymentCode: string;
        attemptNumber: number;
        method: 'COD' | 'BANK_TRANSFER';
        status: string;
        amount: number;
        isSandbox: boolean;
        expiresAt: string;
      } | null = null;

      if (isBankTransferPending) {
        const createdAttempt = await tx.paymentAttempt.create({
          data: {
            orderId: order.id,
            paymentCode: generatePaymentCode(dbNow),
            attemptNumber: 1,
            method: 'BANK_TRANSFER',
            status: 'PENDING',
            amount: pricing.totalAmount,
            isSandbox: true,
            expiresAt: attemptExpiresAt,
            createdAt: dbNow,
          },
          select: {
            id: true,
            paymentCode: true,
            attemptNumber: true,
            method: true,
            status: true,
            amount: true,
            isSandbox: true,
            expiresAt: true,
          },
        });

        paymentAttempt = {
          ...createdAttempt,
          expiresAt: createdAttempt.expiresAt.toISOString(),
        };
      }

      await recordOrderStatusHistory(tx, {
        orderId: order.id,
        previousStatus: null,
        newStatus: order.orderStatus,
        actorType: userId ? 'CUSTOMER' : 'SYSTEM',
        actorUserId: userId,
        eventKey: 'order_created',
        note: isZeroTotal
          ? 'Đơn hàng 0đ được xác nhận thanh toán tự động.'
          : isBankTransferPending
            ? 'Khởi tạo đơn hàng chờ thanh toán chuyển khoản.'
            : 'Khởi tạo đơn hàng thanh toán khi nhận hàng (COD).',
        createdAt: dbNow,
      });

      if (userId) {
        await createNotificationOnce(tx, {
          userId,
          type: 'ORDER',
          title: 'Đặt hàng thành công',
          message: `Đơn hàng ${order.orderCode} đã được tạo thành công.`,
          referenceType: 'ORDER',
          referenceId: order.orderCode,
          actionUrl: `/account/orders/${order.orderCode}`,
          eventKey: `order_created_${order.id}`,
          createdAt: dbNow,
        });

        if (input.saveAddress) {
          const addrCount = await tx.userAddress.count({ where: { userId } });
          if (addrCount < SITE_CONFIG.limits.maxUserAddresses) {
            const recipientName = input.customerName.trim();
            const province = input.province.trim();
            const addressDetail = input.addressDetail.trim();
            const existingSameAddress = await tx.userAddress.findFirst({
              where: {
                userId,
                recipientName,
                recipientPhone: customerPhoneNormalized,
                province,
                addressDetail,
              },
              select: { id: true },
            });

            if (!existingSameAddress) {
              await tx.userAddress.create({
                data: {
                  userId,
                  recipientName,
                  recipientPhone: customerPhoneNormalized,
                  province,
                  addressDetail,
                  label: input.addressLabel?.trim() || 'Nhà riêng',
                  isDefault: addrCount === 0,
                },
              });
            }
          }
        }
      }

      const safeOrderPayload = {
        ...order,
        createdAt: order.createdAt.toISOString(),
      };

      // Cache safe response ONLY — never persist raw orderAccessToken (TC89)
      const cachedResponseBody = {
        order: safeOrderPayload,
        paymentAttempt,
      };

      await tx.idempotencyRecord.create({
        data: {
          idempotencyKey,
          endpoint: 'POST /api/orders',
          requestHash,
          orderId: order.id,
          responseStatus: 201,
          responseBody: cachedResponseBody as Prisma.InputJsonValue,
          expiresAt: idempotencyExpiresAt,
          createdAt: dbNow,
        },
      });

      return {
        statusCode: 201,
        body: {
          ...cachedResponseBody,
          orderAccessToken: tokenPair.rawToken,
          tokenExpiresAt: tokenExpiresAt.toISOString(),
        },
      };
    });

  try {
    return await executeTx();
  } catch (err) {
    // Handle concurrent identical Idempotency-Key race: replay committed record
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const committed = await withPgTransactionRetry(prisma, async (tx) => {
        const dbNow = await getDbNow(tx);
        const rows = await tx.$queryRaw<LockedIdempotencyRow[]>`
          SELECT id, request_hash, order_id, response_status, response_body, expires_at
          FROM idempotency_records
          WHERE idempotency_key = ${idempotencyKey}
          FOR UPDATE
        `;
        const record = rows[0];
        if (!record) return null;
        return replayOrConflictIdempotency(tx, record, requestHash, userId, dbNow);
      });
      if (committed) {
        return committed;
      }
    }
    throw err;
  }
}

export async function getOrderDetails(
  prisma: PrismaClient,
  params: {
    orderCode: string;
    tokenHash?: string;
    userId?: string;
  },
) {
  return withPgTransactionRetry(prisma, async (tx) => {
    const dbNow = await getDbNow(tx);

    const lockedOrders = await tx.$queryRaw<LockedOrderAuthRow[]>`
      SELECT id, order_code, user_id, access_token_hash, access_token_expires_at
      FROM orders
      WHERE order_code = ${params.orderCode}
      FOR UPDATE
    `;

    const locked = lockedOrders[0];
    if (!locked) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
    }

    const isOwner = Boolean(params.userId && locked.user_id && locked.user_id === params.userId);
    const hasValidToken = Boolean(
      params.tokenHash &&
        timingSafeEqualSecret(params.tokenHash, locked.access_token_hash) &&
        dbNow <= new Date(locked.access_token_expires_at),
    );

    if (!isOwner && !hasValidToken) {
      if (params.tokenHash) {
        throw new AppError(
          403,
          'INVALID_OR_EXPIRED_ORDER_TOKEN',
          'Mã xác thực đơn hàng không hợp lệ hoặc đã hết hạn.',
        );
      }
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập đơn hàng này.');
    }

    await lazyExpireOrderAttempts(tx, locked.id, dbNow);

    const order = await tx.order.findUniqueOrThrow({
      where: { id: locked.id },
      include: {
        items: {
          orderBy: { id: 'asc' },
          select: {
            id: true,
            productId: true,
            variantId: true,
            productNameSnapshot: true,
            variantNameSnapshot: true,
            skuSnapshot: true,
            thumbnailUrlSnapshot: true,
            unitPriceSnapshot: true,
            quantity: true,
            lineTotal: true,
          },
        },
        paymentAttempts: {
          orderBy: { attemptNumber: 'desc' },
          select: {
            paymentCode: true,
            attemptNumber: true,
            status: true,
            amount: true,
            isSandbox: true,
            expiresAt: true,
            failureReason: true,
            verifiedAt: true,
            createdAt: true,
          },
        },
        statusHistory: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            previousStatus: true,
            newStatus: true,
            actorType: true,
            eventKey: true,
            note: true,
            createdAt: true,
          },
        },
      },
    });

    const [latestAttempt, ...previousAttempts] = order.paymentAttempts;

    return {
      order: {
        orderCode: order.orderCode,
        userId: order.userId,
        couponCodeSnapshot: order.couponCodeSnapshot,
        couponTypeSnapshot: order.couponTypeSnapshot,
        customerName: order.customerName,
        customerPhone: order.customerPhoneNormalized,
        customerEmail: order.customerEmail,
        province: order.province,
        addressDetail: order.addressDetail,
        note: order.note,
        paymentMethod: order.paymentMethod,
        orderStatus: order.orderStatus,
        paymentStatus: order.paymentStatus,
        subtotal: order.subtotal,
        discountAmount: order.discountAmount,
        productDiscountAmount: order.productDiscountAmount,
        shippingDiscountAmount: order.shippingDiscountAmount,
        shippingFee: order.shippingFee,
        totalAmount: order.totalAmount,
        createdAt: order.createdAt.toISOString(),
      },
      orderItems: order.items,
      statusHistory: order.statusHistory.map((h) => ({
        id: h.id,
        previousStatus: h.previousStatus,
        newStatus: h.newStatus,
        actorType: h.actorType,
        eventKey: h.eventKey,
        note: h.note,
        createdAt: h.createdAt.toISOString(),
      })),
      currentPaymentAttempt: latestAttempt
        ? {
            paymentCode: latestAttempt.paymentCode,
            attemptNumber: latestAttempt.attemptNumber,
            status: latestAttempt.status,
            amount: latestAttempt.amount,
            isSandbox: latestAttempt.isSandbox,
            expiresAt: latestAttempt.expiresAt.toISOString(),
            failureReason: latestAttempt.failureReason,
          }
        : null,
      paymentHistory: previousAttempts.map((attempt) => ({
        paymentCode: attempt.paymentCode,
        attemptNumber: attempt.attemptNumber,
        status: attempt.status,
        amount: attempt.amount,
        isSandbox: attempt.isSandbox,
        expiresAt: attempt.expiresAt.toISOString(),
        failureReason: attempt.failureReason,
        verifiedAt: attempt.verifiedAt ? attempt.verifiedAt.toISOString() : null,
      })),
      serverTime: dbNow.toISOString(),
    };
  });
}

export async function retryOrderPayment(
  prisma: PrismaClient,
  params: {
    orderCode: string;
    tokenHash?: string;
    userId?: string;
  },
) {
  return withPgTransactionRetry(prisma, async (tx) => {
    const dbNow = await getDbNow(tx);

    const lockedOrders = await tx.$queryRaw<LockedOrderAuthRow[]>`
      SELECT id, order_code, user_id, access_token_hash, access_token_expires_at
      FROM orders
      WHERE order_code = ${params.orderCode}
      FOR UPDATE
    `;

    const locked = lockedOrders[0];
    if (!locked) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
    }

    const isOwner = Boolean(params.userId && locked.user_id && locked.user_id === params.userId);
    const hasValidToken = Boolean(
      params.tokenHash &&
        timingSafeEqualSecret(params.tokenHash, locked.access_token_hash) &&
        dbNow <= new Date(locked.access_token_expires_at),
    );

    if (!isOwner && !hasValidToken) {
      if (params.tokenHash) {
        throw new AppError(
          403,
          'INVALID_OR_EXPIRED_ORDER_TOKEN',
          'Mã xác thực đơn hàng không hợp lệ hoặc đã hết hạn.',
        );
      }
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thao tác trên đơn hàng này.');
    }

    await lazyExpireOrderAttempts(tx, locked.id, dbNow);

    const order = await tx.order.findUniqueOrThrow({
      where: { id: locked.id },
      include: {
        items: true,
        paymentAttempts: {
          orderBy: { attemptNumber: 'desc' },
        },
        inventoryReservations: {
          where: { status: 'HELD' },
        },
      },
    });

    if (order.paymentStatus === 'PAID') {
      throw new AppError(409, 'ALREADY_PAID', 'Đơn hàng này đã được thanh toán.');
    }

    if (order.orderStatus !== 'PENDING_PAYMENT' || order.paymentMethod !== 'BANK_TRANSFER') {
      throw new AppError(
        409,
        'ORDER_NOT_RETRYABLE',
        'Đơn hàng không ở trạng thái cho phép thanh toán lại.',
      );
    }

    const activePending = order.paymentAttempts.find(
      (a) => a.status === 'PENDING' && new Date(a.expiresAt) >= dbNow,
    );
    if (activePending) {
      throw new AppError(
        409,
        'ACTIVE_ATTEMPT_EXISTS',
        'Đơn hàng hiện đang có phiên thanh toán còn hiệu lực.',
      );
    }

    if (order.paymentStatus !== 'FAILED' && order.paymentStatus !== 'EXPIRED') {
      throw new AppError(
        409,
        'ORDER_NOT_RETRYABLE',
        'Đơn hàng không đủ điều kiện tạo phiên thanh toán lại.',
      );
    }

    const newExpiresAt = new Date(
      dbNow.getTime() + SITE_CONFIG.payment.attemptExpiryMinutes * 60 * 1000,
    );

    const heldByOrderItemId = new Set(order.inventoryReservations.map((r) => r.orderItemId));
    const itemsToReacquire = order.items.filter((item) => !heldByOrderItemId.has(item.id));

    // Extend any still-HELD reservations (e.g. retry after FAIL within 15m window)
    if (order.inventoryReservations.length > 0) {
      await tx.inventoryReservation.updateMany({
        where: {
          orderId: order.id,
          status: 'HELD',
        },
        data: {
          expiresAt: newExpiresAt,
          updatedAt: dbNow,
        },
      });
    }

    // Canonical Lock Order: ... -> coupon_redemptions -> coupons -> products / product_variants
    if (order.couponId) {
      const redemptions = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT id, status
        FROM coupon_redemptions
        WHERE order_id = ${order.id}::uuid
          AND coupon_id = ${order.couponId}::uuid
        FOR UPDATE
      `;
      const redemption = redemptions[0];
      if (redemption && redemption.status === 'RELEASED') {
        const coupon = await lockAndValidateCouponEligibility(tx, {
          codeOrId: { id: order.couponId },
          userId: order.userId,
          dbNow,
          excludeOrderId: order.id,
          isRetry: true,
        });
        assertCouponSubtotalConstraints(coupon, order.subtotal, true);

        await tx.coupon.update({
          where: { id: coupon.id },
          data: { usedCount: { increment: 1 }, updatedAt: dbNow },
        });
        await tx.couponRedemption.update({
          where: { id: redemption.id },
          data: { status: 'RESERVED', releasedAt: null, updatedAt: dbNow },
        });
      }
    }

    // Re-lock and re-acquire stock for EXPIRED/RELEASED items (BR-INV-07, TC46, TC47)
    if (itemsToReacquire.length > 0) {
      await lockAndValidateOrderLines(
        tx,
        itemsToReacquire.map((item) => ({
          productId: item.productId,
          variantId: item.variantId,
          quantity: item.quantity,
        })),
        'INSUFFICIENT_STOCK_FOR_RETRY',
      );

      await deductStockForLines(
        tx,
        itemsToReacquire.map((item) => ({
          productId: item.productId,
          variantId: item.variantId,
          quantity: item.quantity,
        })),
      );

      for (const item of itemsToReacquire) {
        await tx.inventoryReservation.create({
          data: {
            orderId: order.id,
            orderItemId: item.id,
            productId: item.productId,
            variantId: item.variantId,
            quantity: item.quantity,
            status: 'HELD',
            expiresAt: newExpiresAt,
          },
        });
      }
    }

    const lastAttemptNumber = order.paymentAttempts[0]?.attemptNumber ?? 0;
    const newAttempt = await tx.paymentAttempt.create({
      data: {
        orderId: order.id,
        paymentCode: generatePaymentCode(dbNow),
        attemptNumber: lastAttemptNumber + 1,
        method: 'BANK_TRANSFER',
        status: 'PENDING',
        amount: order.totalAmount,
        isSandbox: true,
        expiresAt: newExpiresAt,
        createdAt: dbNow,
      },
      select: {
        id: true,
        paymentCode: true,
        attemptNumber: true,
        method: true,
        status: true,
        amount: true,
        isSandbox: true,
        expiresAt: true,
      },
    });

    const updatedOrder = await tx.order.update({
      where: { id: order.id },
      data: {
        paymentStatus: 'PENDING',
        updatedAt: dbNow,
      },
      select: {
        id: true,
        orderCode: true,
        orderStatus: true,
        paymentStatus: true,
        paymentMethod: true,
        subtotal: true,
        discountAmount: true,
        productDiscountAmount: true,
        shippingDiscountAmount: true,
        shippingFee: true,
        totalAmount: true,
        createdAt: true,
      },
    });

    return {
      order: {
        ...updatedOrder,
        createdAt: updatedOrder.createdAt.toISOString(),
      },
      paymentAttempt: {
        ...newAttempt,
        expiresAt: newAttempt.expiresAt.toISOString(),
      },
    };
  });
}

const TRACK_ORDER_SELECT = {
  id: true,
  orderCode: true,
  customerName: true,
  customerPhoneNormalized: true,
  province: true,
  orderStatus: true,
  paymentStatus: true,
  paymentMethod: true,
  totalAmount: true,
  createdAt: true,
  _count: {
    select: { items: true },
  },
  items: {
    select: { productNameSnapshot: true },
    orderBy: { id: 'asc' as const },
    take: 1,
  },
} satisfies Prisma.OrderSelect;

type TrackOrderRow = Prisma.OrderGetPayload<{ select: typeof TRACK_ORDER_SELECT }>;

function toMaskedOrderSummary(row: TrackOrderRow) {
  return {
    orderCode: row.orderCode,
    customerNameMasked: maskCustomerName(row.customerName),
    phoneMasked: maskPhone(row.customerPhoneNormalized),
    addressMasked: maskAddress(row.province),
    orderStatus: row.orderStatus,
    paymentStatus: row.paymentStatus,
    paymentMethod: row.paymentMethod,
    totalAmount: row.totalAmount,
    createdAt: row.createdAt.toISOString(),
    itemCount: row._count.items,
    firstItemName: row.items[0]?.productNameSnapshot ?? null,
  };
}

export async function trackOrder(
  prisma: PrismaClient,
  params: {
    orderCode: string;
    phone?: string;
  },
) {
  const rawPhone = params.phone?.trim();
  let normalizedPhone: string | undefined;
  if (rawPhone) {
    const parsed = tryNormalizeVietnamesePhone(rawPhone);
    if (!parsed) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Số điện thoại tra cứu không đúng định dạng Việt Nam.',
      );
    }
    normalizedPhone = parsed;
  }

  const normalizedCode = params.orderCode.trim().toUpperCase();

  return withPgTransactionRetry(prisma, async (tx) => {
    const dbNow = await getDbNow(tx);

    const lockedRows = normalizedPhone
      ? await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM orders
          WHERE order_code = ${normalizedCode}
            AND customer_phone_normalized = ${normalizedPhone}
          FOR UPDATE
        `
      : await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM orders
          WHERE order_code = ${normalizedCode}
          FOR UPDATE
        `;

    const order = lockedRows[0];
    if (!order) {
      throw new AppError(
        404,
        'ORDER_TRACK_NOT_FOUND',
        normalizedPhone
          ? 'Không tìm thấy đơn hàng khớp với mã đơn và số điện thoại đã nhập.'
          : 'Không tìm thấy đơn hàng khớp với mã đơn đã nhập.',
      );
    }

    await lazyExpireOrderAttempts(tx, order.id, dbNow);

    const statusHistory = await tx.orderStatusHistory.findMany({
      where: { orderId: order.id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        previousStatus: true,
        newStatus: true,
        actorType: true,
        eventKey: true,
        note: true,
        createdAt: true,
      },
    });

    // Only issue an access token when phone ownership is verified (BR-ORDER-09)
    if (normalizedPhone) {
      const freshToken = generateOrderAccessToken();
      const tokenExpiresAt = new Date(
        dbNow.getTime() + SITE_CONFIG.payment.orderTokenTtlHours * 60 * 60 * 1000,
      );

      const updated = await tx.order.update({
        where: { id: order.id },
        data: {
          accessTokenHash: freshToken.tokenHash,
          accessTokenExpiresAt: tokenExpiresAt,
        },
        select: TRACK_ORDER_SELECT,
      });

      return {
        orderSummary: toMaskedOrderSummary(updated),
        statusHistory: statusHistory.map((h) => ({ ...h, createdAt: h.createdAt.toISOString() })),
        orderAccessToken: freshToken.rawToken,
        tokenExpiresAt: tokenExpiresAt.toISOString(),
        requiresPhoneVerification: false,
      };
    }

    const summaryRow = await tx.order.findUniqueOrThrow({
      where: { id: order.id },
      select: TRACK_ORDER_SELECT,
    });

    return {
      orderSummary: toMaskedOrderSummary(summaryRow),
      statusHistory: statusHistory.map((h) => ({ ...h, createdAt: h.createdAt.toISOString() })),
      orderAccessToken: null,
      tokenExpiresAt: null,
      requiresPhoneVerification: true,
    };
  });
}

export async function trackOrdersByPhone(
  prisma: PrismaClient,
  params: {
    phone: string;
  },
) {
  const normalizedPhone = tryNormalizeVietnamesePhone(params.phone);
  if (!normalizedPhone) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Số điện thoại tra cứu không đúng định dạng Việt Nam.',
    );
  }

  return withPgTransactionRetry(prisma, async (tx) => {
    const dbNow = await getDbNow(tx);

    const pendingOrders = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM orders
      WHERE customer_phone_normalized = ${normalizedPhone}
        AND order_status = 'PENDING_PAYMENT'::"OrderStatus"
        AND payment_status IN ('PENDING'::"OrderPaymentStatus", 'FAILED'::"OrderPaymentStatus")
      ORDER BY id ASC
      FOR UPDATE
    `;

    for (const pending of pendingOrders) {
      await lazyExpireOrderAttempts(tx, pending.id, dbNow);
    }

    const rows = await tx.order.findMany({
      where: { customerPhoneNormalized: normalizedPhone },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: TRACK_ORDER_SELECT,
    });

    if (rows.length === 0) {
      throw new AppError(
        404,
        'ORDER_TRACK_NOT_FOUND',
        'Không tìm thấy đơn hàng nào khớp với số điện thoại đã nhập.',
      );
    }

    return {
      items: rows.map(toMaskedOrderSummary),
      total: rows.length,
    };
  });
}

export async function getOrderHistorySummaries(
  prisma: PrismaClient,
  params: {
    orderCodes: string[];
  },
) {
  const normalizedCodes = Array.from(
    new Set(
      params.orderCodes
        .map((c) => c.trim().toUpperCase())
        .filter((c) => c.length >= 5 && c.length <= 32),
    ),
  ).slice(0, 20);

  if (normalizedCodes.length === 0) {
    return { items: [] };
  }

  return withPgTransactionRetry(prisma, async (tx) => {
    const dbNow = await getDbNow(tx);

    const pendingOrders = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM orders
      WHERE order_code = ANY(${normalizedCodes}::text[])
        AND order_status = 'PENDING_PAYMENT'::"OrderStatus"
        AND payment_status IN ('PENDING'::"OrderPaymentStatus", 'FAILED'::"OrderPaymentStatus")
      ORDER BY id ASC
      FOR UPDATE
    `;

    for (const pending of pendingOrders) {
      await lazyExpireOrderAttempts(tx, pending.id, dbNow);
    }

    const rows = await tx.order.findMany({
      where: { orderCode: { in: normalizedCodes } },
      orderBy: { createdAt: 'desc' },
      select: {
        orderCode: true,
        orderStatus: true,
        paymentStatus: true,
        paymentMethod: true,
        totalAmount: true,
        createdAt: true,
        _count: {
          select: { items: true },
        },
        items: {
          select: { productNameSnapshot: true },
          orderBy: { id: 'asc' },
          take: 1,
        },
      },
    });

    return {
      items: rows.map((row) => ({
        orderCode: row.orderCode,
        orderStatus: row.orderStatus,
        paymentStatus: row.paymentStatus,
        paymentMethod: row.paymentMethod,
        totalAmount: row.totalAmount,
        createdAt: row.createdAt.toISOString(),
        itemCount: row._count.items,
        firstItemName: row.items[0]?.productNameSnapshot ?? null,
      })),
    };
  });
}
