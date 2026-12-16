import type { OrderStatus, Prisma, PrismaClient } from '@prisma/client';
import { SITE_CONFIG } from '../../config/site-config';
import { withPgTransactionRetry } from '../../lib/pg-retry';
import { AppError } from '../../middleware/error-handler';
import { tryNormalizeVietnamesePhone } from '../orders/phone';
import { getOrderDetails } from '../orders/orders.service';
import { getDbNow, lazyExpireOrderAttempts } from '../payments/payment-expiration.service';

const PROFILE_SELECT = {
  id: true,
  email: true,
  fullName: true,
  phoneNormalized: true,
  role: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

const ADDRESS_SELECT = {
  id: true,
  userId: true,
  recipientName: true,
  recipientPhone: true,
  province: true,
  addressDetail: true,
  label: true,
  isDefault: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserAddressSelect;

function formatProfile(user: Prisma.UserGetPayload<{ select: typeof PROFILE_SELECT }>) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phoneNormalized: user.phoneNormalized,
    role: user.role,
    isActive: user.isActive,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

function formatAddress(addr: Prisma.UserAddressGetPayload<{ select: typeof ADDRESS_SELECT }>) {
  return {
    id: addr.id,
    recipientName: addr.recipientName,
    recipientPhone: addr.recipientPhone,
    province: addr.province,
    addressDetail: addr.addressDetail,
    label: addr.label,
    isDefault: addr.isDefault,
    createdAt: addr.createdAt.toISOString(),
    updatedAt: addr.updatedAt.toISOString(),
  };
}

async function lockUserRow(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id
    FROM users
    WHERE id = ${userId}::uuid
    FOR UPDATE
  `;
  if (!rows[0]) {
    throw new AppError(401, 'UNAUTHORIZED', 'Tài khoản không tồn tại.');
  }
}

export async function getAccountProfile(prisma: PrismaClient, userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: PROFILE_SELECT,
  });

  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.');
  }

  return { user: formatProfile(user) };
}

export async function updateAccountProfile(
  prisma: PrismaClient,
  params: {
    userId: string;
    fullName?: string;
    phone?: string | null;
  },
) {
  const updateData: Prisma.UserUpdateInput = {};

  if (params.fullName !== undefined) {
    updateData.fullName = params.fullName.trim();
  }

  if (params.phone !== undefined) {
    const trimmed = params.phone === null ? '' : params.phone.trim();
    if (trimmed === '') {
      updateData.phoneNormalized = null;
    } else {
      const normalized = tryNormalizeVietnamesePhone(trimmed);
      if (!normalized) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Số điện thoại không đúng định dạng Việt Nam (ví dụ: 0912345678).',
        );
      }
      updateData.phoneNormalized = normalized;
    }
  }

  const updated = await prisma.user.update({
    where: { id: params.userId },
    data: updateData,
    select: PROFILE_SELECT,
  });

  return { user: formatProfile(updated) };
}

export async function getAccountOrders(
  prisma: PrismaClient,
  params: {
    userId: string;
    page: number;
    pageSize: number;
    status?: OrderStatus;
  },
) {
  return withPgTransactionRetry(prisma, async (tx) => {
    const dbNow = await getDbNow(tx);

    // Lazily expire any overdue PENDING_PAYMENT orders owned by this user
    const pendingOrders = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM orders
      WHERE user_id = ${params.userId}::uuid
        AND order_status = 'PENDING_PAYMENT'::"OrderStatus"
        AND payment_status IN ('PENDING'::"OrderPaymentStatus", 'FAILED'::"OrderPaymentStatus")
      ORDER BY id ASC
      FOR UPDATE
    `;

    for (const pending of pendingOrders) {
      await lazyExpireOrderAttempts(tx, pending.id, dbNow);
    }

    const where: Prisma.OrderWhereInput = {
      userId: params.userId,
      ...(params.status ? { orderStatus: params.status } : {}),
    };

    const skip = (params.page - 1) * params.pageSize;

    const [total, orders] = await Promise.all([
      tx.order.count({ where }),
      tx.order.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: params.pageSize,
        select: {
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
          couponCodeSnapshot: true,
          createdAt: true,
          _count: {
            select: { items: true },
          },
          items: {
            orderBy: { id: 'asc' },
            take: 2,
            select: {
              productNameSnapshot: true,
              variantNameSnapshot: true,
              thumbnailUrlSnapshot: true,
              quantity: true,
            },
          },
        },
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / params.pageSize));

    return {
      items: orders.map((o) => ({
        orderCode: o.orderCode,
        orderStatus: o.orderStatus,
        paymentStatus: o.paymentStatus,
        paymentMethod: o.paymentMethod,
        subtotal: o.subtotal,
        discountAmount: o.discountAmount,
        productDiscountAmount: o.productDiscountAmount,
        shippingDiscountAmount: o.shippingDiscountAmount,
        shippingFee: o.shippingFee,
        totalAmount: o.totalAmount,
        couponCodeSnapshot: o.couponCodeSnapshot,
        createdAt: o.createdAt.toISOString(),
        itemCount: o._count.items,
        firstItemName: o.items[0]?.productNameSnapshot ?? null,
        firstItemThumbnail: o.items[0]?.thumbnailUrlSnapshot ?? null,
        itemsPreview: o.items,
      })),
      total,
      page: params.page,
      pageSize: params.pageSize,
      totalPages,
    };
  });
}

export async function getAccountOrderDetail(
  prisma: PrismaClient,
  params: { userId: string; orderCode: string },
) {
  return getOrderDetails(prisma, {
    orderCode: params.orderCode.trim().toUpperCase(),
    userId: params.userId,
  });
}

export async function listUserAddresses(prisma: PrismaClient, userId: string) {
  const items = await prisma.userAddress.findMany({
    where: { userId },
    orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }, { createdAt: 'desc' }],
    select: ADDRESS_SELECT,
  });

  return {
    items: items.map(formatAddress),
    total: items.length,
    maxAddresses: SITE_CONFIG.limits.maxUserAddresses,
  };
}

export async function createUserAddress(
  prisma: PrismaClient,
  params: {
    userId: string;
    recipientName: string;
    recipientPhone: string;
    province: string;
    addressDetail: string;
    label?: string;
    isDefault?: boolean;
  },
) {
  const normalizedPhone = tryNormalizeVietnamesePhone(params.recipientPhone);
  if (!normalizedPhone) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Số điện thoại người nhận không đúng định dạng Việt Nam (ví dụ: 0912345678).',
    );
  }

  return withPgTransactionRetry(prisma, async (tx) => {
    await lockUserRow(tx, params.userId);

    const existingCount = await tx.userAddress.count({
      where: { userId: params.userId },
    });

    if (existingCount >= SITE_CONFIG.limits.maxUserAddresses) {
      throw new AppError(
        400,
        'ADDRESS_LIMIT_EXCEEDED',
        `Bạn chỉ có thể lưu tối đa ${SITE_CONFIG.limits.maxUserAddresses} địa chỉ giao hàng.`,
      );
    }

    const shouldBeDefault = existingCount === 0 || params.isDefault === true;

    if (shouldBeDefault && existingCount > 0) {
      await tx.userAddress.updateMany({
        where: { userId: params.userId, isDefault: true },
        data: { isDefault: false },
      });
    }

    const created = await tx.userAddress.create({
      data: {
        userId: params.userId,
        recipientName: params.recipientName.trim(),
        recipientPhone: normalizedPhone,
        province: params.province.trim(),
        addressDetail: params.addressDetail.trim(),
        label: params.label?.trim() || 'Nhà riêng',
        isDefault: shouldBeDefault,
      },
      select: ADDRESS_SELECT,
    });

    return { address: formatAddress(created) };
  });
}

export async function updateUserAddress(
  prisma: PrismaClient,
  params: {
    userId: string;
    addressId: string;
    recipientName?: string;
    recipientPhone?: string;
    province?: string;
    addressDetail?: string;
    label?: string;
    isDefault?: boolean;
  },
) {
  let normalizedPhone: string | undefined;
  if (params.recipientPhone !== undefined) {
    const parsed = tryNormalizeVietnamesePhone(params.recipientPhone);
    if (!parsed) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Số điện thoại người nhận không đúng định dạng Việt Nam (ví dụ: 0912345678).',
      );
    }
    normalizedPhone = parsed;
  }

  return withPgTransactionRetry(prisma, async (tx) => {
    await lockUserRow(tx, params.userId);

    const existing = await tx.userAddress.findUnique({
      where: { id: params.addressId },
      select: ADDRESS_SELECT,
    });

    if (!existing) {
      throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Không tìm thấy địa chỉ giao hàng.');
    }

    if (existing.userId !== params.userId) {
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền chỉnh sửa địa chỉ này.');
    }

    if (params.isDefault === true && !existing.isDefault) {
      await tx.userAddress.updateMany({
        where: {
          userId: params.userId,
          isDefault: true,
          id: { not: params.addressId },
        },
        data: { isDefault: false },
      });
    }

    const updated = await tx.userAddress.update({
      where: { id: params.addressId },
      data: {
        ...(params.recipientName !== undefined
          ? { recipientName: params.recipientName.trim() }
          : {}),
        ...(normalizedPhone !== undefined ? { recipientPhone: normalizedPhone } : {}),
        ...(params.province !== undefined ? { province: params.province.trim() } : {}),
        ...(params.addressDetail !== undefined
          ? { addressDetail: params.addressDetail.trim() }
          : {}),
        ...(params.label !== undefined ? { label: params.label.trim() } : {}),
        ...(params.isDefault !== undefined ? { isDefault: params.isDefault } : {}),
      },
      select: ADDRESS_SELECT,
    });

    return { address: formatAddress(updated) };
  });
}

export async function setDefaultUserAddress(
  prisma: PrismaClient,
  params: { userId: string; addressId: string },
) {
  return withPgTransactionRetry(prisma, async (tx) => {
    await lockUserRow(tx, params.userId);

    const existing = await tx.userAddress.findUnique({
      where: { id: params.addressId },
      select: ADDRESS_SELECT,
    });

    if (!existing) {
      throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Không tìm thấy địa chỉ giao hàng.');
    }

    if (existing.userId !== params.userId) {
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thao tác trên địa chỉ này.');
    }

    if (existing.isDefault) {
      return { address: formatAddress(existing) };
    }

    await tx.userAddress.updateMany({
      where: {
        userId: params.userId,
        isDefault: true,
        id: { not: params.addressId },
      },
      data: { isDefault: false },
    });

    const updated = await tx.userAddress.update({
      where: { id: params.addressId },
      data: { isDefault: true },
      select: ADDRESS_SELECT,
    });

    return { address: formatAddress(updated) };
  });
}

export async function deleteUserAddress(
  prisma: PrismaClient,
  params: { userId: string; addressId: string },
) {
  return withPgTransactionRetry(prisma, async (tx) => {
    await lockUserRow(tx, params.userId);

    const existing = await tx.userAddress.findUnique({
      where: { id: params.addressId },
      select: { id: true, userId: true, isDefault: true },
    });

    if (!existing) {
      throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Không tìm thấy địa chỉ giao hàng.');
    }

    if (existing.userId !== params.userId) {
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xóa địa chỉ này.');
    }

    await tx.userAddress.delete({
      where: { id: params.addressId },
    });

    let promotedDefaultId: string | null = null;
    if (existing.isDefault) {
      const nextDefault = await tx.userAddress.findFirst({
        where: { userId: params.userId },
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        select: { id: true },
      });

      if (nextDefault) {
        await tx.userAddress.update({
          where: { id: nextDefault.id },
          data: { isDefault: true },
        });
        promotedDefaultId = nextDefault.id;
      }
    }

    return {
      deletedId: params.addressId,
      promotedDefaultId,
    };
  });
}
