import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import { SITE_CONFIG } from '../../config/site-config';
import {
  generateOrderAccessToken,
  generateOrderCode,
  generatePaymentCode,
  timingSafeEqualSecret,
} from '../../lib/crypto';
import { AppError } from '../../middleware/error-handler';
import { getDbNow, lazyExpireOrderAttempts } from '../payments/payment-expiration.service';
import { buildOrderRequestHash } from './idempotency.service';
import { deductStockForLines, lockAndValidateOrderLines } from './inventory.service';
import { mergeOrderLineItems } from './line-items';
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
  access_token_hash: string;
  access_token_expires_at: Date;
}

async function replayOrConflictIdempotency(
  tx: Prisma.TransactionClient,
  record: LockedIdempotencyRow,
  requestHash: string,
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
  },
) {
  const { idempotencyKey, input } = params;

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
    prisma.$transaction(async (tx) => {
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
          return replayOrConflictIdempotency(tx, existing, requestHash, dbNow);
        }
        await tx.idempotencyRecord.delete({ where: { id: existing.id } });
      }

      const resolvedLines = await lockAndValidateOrderLines(tx, mergedLines, 'OUT_OF_STOCK');
      const pricing = computeOrderPricing(
        resolvedLines.map((line) => ({ unitPrice: line.unitPrice, quantity: line.quantity })),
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
          'Giá sản phẩm hoặc phí vận chuyển đã thay đổi. Vui lòng xác nhận giá mới trước khi đặt hàng.',
          { pricing },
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

      const isBankTransfer = input.paymentMethod === 'BANK_TRANSFER';
      const orderCode = generateOrderCode(dbNow);

      const order = await tx.order.create({
        data: {
          orderCode,
          accessTokenHash: tokenPair.tokenHash,
          accessTokenExpiresAt: tokenExpiresAt,
          customerName: input.customerName.trim(),
          customerPhoneNormalized,
          customerEmail: input.customerEmail ? input.customerEmail.trim().toLowerCase() : null,
          province: input.province.trim(),
          addressDetail: input.addressDetail.trim(),
          note: input.note ? input.note.trim() : null,
          paymentMethod: input.paymentMethod,
          orderStatus: isBankTransfer ? 'PENDING_PAYMENT' : 'PLACED',
          paymentStatus: isBankTransfer ? 'PENDING' : 'UNPAID',
          subtotal: pricing.subtotal,
          discountAmount: pricing.discountAmount,
          shippingFee: pricing.shippingFee,
          totalAmount: pricing.totalAmount,
          createdAt: dbNow,
        },
        select: {
          id: true,
          orderCode: true,
          orderStatus: true,
          paymentStatus: true,
          paymentMethod: true,
          subtotal: true,
          discountAmount: true,
          shippingFee: true,
          totalAmount: true,
          createdAt: true,
        },
      });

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
            status: isBankTransfer ? 'HELD' : 'COMMITTED',
            expiresAt: isBankTransfer ? attemptExpiresAt : null,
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

      if (isBankTransfer) {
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

      const safeOrderPayload = {
        ...order,
        createdAt: order.createdAt.toISOString(),
      };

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
      const committed = await prisma.$transaction(async (tx) => {
        const dbNow = await getDbNow(tx);
        const rows = await tx.$queryRaw<LockedIdempotencyRow[]>`
          SELECT id, request_hash, order_id, response_status, response_body, expires_at
          FROM idempotency_records
          WHERE idempotency_key = ${idempotencyKey}
          FOR UPDATE
        `;
        const record = rows[0];
        if (!record) return null;
        return replayOrConflictIdempotency(tx, record, requestHash, dbNow);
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
    tokenHash: string;
  },
) {
  return prisma.$transaction(async (tx) => {
    const dbNow = await getDbNow(tx);

    const lockedOrders = await tx.$queryRaw<LockedOrderAuthRow[]>`
      SELECT id, order_code, access_token_hash, access_token_expires_at
      FROM orders
      WHERE order_code = ${params.orderCode}
      FOR UPDATE
    `;

    const locked = lockedOrders[0];
    if (!locked) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
    }

    if (
      !timingSafeEqualSecret(params.tokenHash, locked.access_token_hash) ||
      dbNow > new Date(locked.access_token_expires_at)
    ) {
      throw new AppError(
        403,
        'INVALID_OR_EXPIRED_ORDER_TOKEN',
        'Mã xác thực đơn hàng không hợp lệ hoặc đã hết hạn.',
      );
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
      },
    });

    const [latestAttempt, ...previousAttempts] = order.paymentAttempts;

    return {
      order: {
        orderCode: order.orderCode,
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
        shippingFee: order.shippingFee,
        totalAmount: order.totalAmount,
        createdAt: order.createdAt.toISOString(),
      },
      orderItems: order.items,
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
    tokenHash: string;
  },
) {
  return prisma.$transaction(async (tx) => {
    const dbNow = await getDbNow(tx);

    const lockedOrders = await tx.$queryRaw<LockedOrderAuthRow[]>`
      SELECT id, order_code, access_token_hash, access_token_expires_at
      FROM orders
      WHERE order_code = ${params.orderCode}
      FOR UPDATE
    `;

    const locked = lockedOrders[0];
    if (!locked) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
    }

    if (
      !timingSafeEqualSecret(params.tokenHash, locked.access_token_hash) ||
      dbNow > new Date(locked.access_token_expires_at)
    ) {
      throw new AppError(
        403,
        'INVALID_OR_EXPIRED_ORDER_TOKEN',
        'Mã xác thực đơn hàng không hợp lệ hoặc đã hết hạn.',
      );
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

  return prisma.$transaction(async (tx) => {
    const dbNow = await getDbNow(tx);

    const order = await tx.order.findFirst({
      where: normalizedPhone
        ? {
            orderCode: normalizedCode,
            customerPhoneNormalized: normalizedPhone,
          }
        : {
            orderCode: normalizedCode,
          },
      select: { id: true },
    });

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

  return prisma.$transaction(async (tx) => {
    const dbNow = await getDbNow(tx);

    const pendingOrders = await tx.order.findMany({
      where: {
        customerPhoneNormalized: normalizedPhone,
        orderStatus: 'PENDING_PAYMENT',
        paymentStatus: 'PENDING',
      },
      select: { id: true },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });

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

  return prisma.$transaction(async (tx) => {
    const dbNow = await getDbNow(tx);

    const pendingOrders = await tx.order.findMany({
      where: {
        orderCode: { in: normalizedCodes },
        orderStatus: 'PENDING_PAYMENT',
        paymentStatus: 'PENDING',
      },
      select: { id: true },
    });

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
