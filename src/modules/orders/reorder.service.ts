import type { PrismaClient } from '@prisma/client';
import { SITE_CONFIG } from '../../config/site-config';
import { timingSafeEqualSecret } from '../../lib/crypto';
import { AppError } from '../../middleware/error-handler';
import { getDbNow } from '../payments/payment-expiration.service';

export interface ReorderValidItem {
  productId: string;
  variantId: string | null;
  slug: string;
  productName: string;
  variantName: string | null;
  sku: string;
  thumbnailUrl: string;
  oldUnitPrice: number;
  currentUnitPrice: number;
  priceChanged: boolean;
  requestedQuantity: number;
  adjustedQuantity: number;
  quantityAdjusted: boolean;
  availableStock: number;
}

export interface ReorderUnavailableItem {
  productId: string;
  variantId: string | null;
  productName: string;
  variantName: string | null;
  thumbnailUrl: string;
  requestedQuantity: number;
  reason: 'OUT_OF_STOCK' | 'INACTIVE' | 'VARIANT_INACTIVE';
  reasonMessage: string;
}

export async function previewOrderReorder(
  prisma: PrismaClient,
  params: {
    orderCode: string;
    tokenHash?: string;
    userId?: string;
  },
) {
  const dbNow = await getDbNow(prisma);

  const order = await prisma.order.findUnique({
    where: { orderCode: params.orderCode },
    select: {
      id: true,
      orderCode: true,
      userId: true,
      accessTokenHash: true,
      accessTokenExpiresAt: true,
      items: {
        orderBy: { id: 'asc' },
        select: {
          productId: true,
          variantId: true,
          productNameSnapshot: true,
          variantNameSnapshot: true,
          thumbnailUrlSnapshot: true,
          unitPriceSnapshot: true,
          quantity: true,
          product: {
            select: {
              id: true,
              slug: true,
              sku: true,
              name: true,
              thumbnailUrl: true,
              price: true,
              hasVariants: true,
              stockQuantity: true,
              isActive: true,
              category: { select: { isActive: true } },
            },
          },
          variant: {
            select: {
              id: true,
              sku: true,
              name: true,
              imageUrl: true,
              priceOverride: true,
              stockQuantity: true,
              isActive: true,
            },
          },
        },
      },
    },
  });

  if (!order) {
    throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
  }

  const isOwner = Boolean(params.userId && order.userId && order.userId === params.userId);
  const hasValidToken = Boolean(
    params.tokenHash &&
      timingSafeEqualSecret(params.tokenHash, order.accessTokenHash) &&
      dbNow <= new Date(order.accessTokenExpiresAt),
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

  const validItems: ReorderValidItem[] = [];
  const unavailableItems: ReorderUnavailableItem[] = [];

  for (const item of order.items) {
    const product = item.product;
    if (!product || !product.isActive || !product.category.isActive) {
      unavailableItems.push({
        productId: item.productId,
        variantId: item.variantId,
        productName: product?.name ?? item.productNameSnapshot,
        variantName: item.variantNameSnapshot,
        thumbnailUrl: product?.thumbnailUrl ?? item.thumbnailUrlSnapshot,
        requestedQuantity: item.quantity,
        reason: 'INACTIVE',
        reasonMessage: 'Sản phẩm hoặc danh mục hiện đã ngừng kinh doanh.',
      });
      continue;
    }

    if (product.hasVariants) {
      const variant = item.variant;
      if (!variant || !variant.isActive) {
        unavailableItems.push({
          productId: product.id,
          variantId: item.variantId,
          productName: product.name,
          variantName: variant?.name ?? item.variantNameSnapshot,
          thumbnailUrl: variant?.imageUrl ?? product.thumbnailUrl,
          requestedQuantity: item.quantity,
          reason: 'VARIANT_INACTIVE',
          reasonMessage: 'Phân loại màu sắc đã chọn hiện ngừng kinh doanh.',
        });
        continue;
      }

      if (variant.stockQuantity <= 0) {
        unavailableItems.push({
          productId: product.id,
          variantId: variant.id,
          productName: product.name,
          variantName: variant.name,
          thumbnailUrl: variant.imageUrl ?? product.thumbnailUrl,
          requestedQuantity: item.quantity,
          reason: 'OUT_OF_STOCK',
          reasonMessage: 'Phân loại sản phẩm hiện đang hết hàng.',
        });
        continue;
      }

      const currentUnitPrice = variant.priceOverride ?? product.price;
      const adjustedQuantity = Math.min(
        item.quantity,
        variant.stockQuantity,
        SITE_CONFIG.limits.maxLineQuantity,
      );

      validItems.push({
        productId: product.id,
        variantId: variant.id,
        slug: product.slug,
        productName: product.name,
        variantName: variant.name,
        sku: variant.sku,
        thumbnailUrl: variant.imageUrl ?? product.thumbnailUrl,
        oldUnitPrice: item.unitPriceSnapshot,
        currentUnitPrice,
        priceChanged: currentUnitPrice !== item.unitPriceSnapshot,
        requestedQuantity: item.quantity,
        adjustedQuantity,
        quantityAdjusted: adjustedQuantity < item.quantity,
        availableStock: variant.stockQuantity,
      });
      continue;
    }

    const availableStock = product.stockQuantity ?? 0;
    if (availableStock <= 0) {
      unavailableItems.push({
        productId: product.id,
        variantId: null,
        productName: product.name,
        variantName: null,
        thumbnailUrl: product.thumbnailUrl,
        requestedQuantity: item.quantity,
        reason: 'OUT_OF_STOCK',
        reasonMessage: 'Sản phẩm hiện đang hết hàng.',
      });
      continue;
    }

    const adjustedQuantity = Math.min(
      item.quantity,
      availableStock,
      SITE_CONFIG.limits.maxLineQuantity,
    );

    validItems.push({
      productId: product.id,
      variantId: null,
      slug: product.slug,
      productName: product.name,
      variantName: null,
      sku: product.sku,
      thumbnailUrl: product.thumbnailUrl,
      oldUnitPrice: item.unitPriceSnapshot,
      currentUnitPrice: product.price,
      priceChanged: product.price !== item.unitPriceSnapshot,
      requestedQuantity: item.quantity,
      adjustedQuantity,
      quantityAdjusted: adjustedQuantity < item.quantity,
      availableStock,
    });
  }

  return {
    orderCode: order.orderCode,
    validItems,
    unavailableItems,
    canAddAny: validItems.length > 0,
    hasPriceChanges: validItems.some((i) => i.priceChanged),
    hasStockAdjustments: validItems.some((i) => i.quantityAdjusted),
  };
}
