import type { PrismaClient } from '@prisma/client';
import { AppError } from '../../middleware/error-handler';
import {
  EMPTY_REVIEW_SUMMARY,
  fetchProductReviewSummaries,
} from '../products/review-summary.helper';

function computeTotalStock(product: {
  hasVariants: boolean;
  stockQuantity: number | null;
  variants: Array<{ stockQuantity: number }>;
}): number {
  if (!product.hasVariants) {
    return product.stockQuantity ?? 0;
  }
  return product.variants.reduce((sum, v) => sum + v.stockQuantity, 0);
}

/**
 * Returns user's saved wishlist items filtered to active products in active categories,
 * ordered by createdAt DESC.
 */
export async function getUserWishlist(prisma: PrismaClient, userId: string) {
  const rows = await prisma.wishlistItem.findMany({
    where: {
      userId,
      product: {
        isActive: true,
        category: { isActive: true },
      },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    select: {
      id: true,
      productId: true,
      createdAt: true,
      product: {
        select: {
          id: true,
          name: true,
          slug: true,
          sku: true,
          brand: true,
          shortDescription: true,
          thumbnailUrl: true,
          price: true,
          compareAtPrice: true,
          hasVariants: true,
          stockQuantity: true,
          isFeatured: true,
          isNew: true,
          category: {
            select: {
              id: true,
              name: true,
              slug: true,
            },
          },
          variants: {
            where: { isActive: true },
            orderBy: { sku: 'asc' },
            select: {
              id: true,
              name: true,
              sku: true,
              colorHex: true,
              imageUrl: true,
              priceOverride: true,
              stockQuantity: true,
            },
          },
        },
      },
    },
  });

  const reviewSummaries = await fetchProductReviewSummaries(
    prisma,
    rows.map((r) => r.productId),
  );

  return {
    items: rows.map((row) => {
      const reviewSummary = reviewSummaries.get(row.productId) ?? EMPTY_REVIEW_SUMMARY;
      return {
        id: row.id,
        productId: row.productId,
        createdAt: row.createdAt.toISOString(),
        product: {
          id: row.product.id,
          name: row.product.name,
          slug: row.product.slug,
          sku: row.product.sku,
          brand: row.product.brand,
          shortDescription: row.product.shortDescription,
          thumbnailUrl: row.product.thumbnailUrl,
          price: row.product.price,
          compareAtPrice: row.product.compareAtPrice,
          hasVariants: row.product.hasVariants,
          totalStock: computeTotalStock(row.product),
          isFeatured: row.product.isFeatured,
          isNew: row.product.isNew,
          category: row.product.category,
          variants: row.product.variants.map((v) => ({
            ...v,
            effectivePrice: v.priceOverride ?? row.product.price,
          })),
          avgRating: reviewSummary.avgRating,
          reviewCount: reviewSummary.totalReviews,
          reviewSummary,
        },
      };
    }),
    total: rows.length,
  };
}

/**
 * Idempotently adds an active product to user's wishlist. Rejects inactive/missing products with 404.
 */
export async function addWishlistItem(
  prisma: PrismaClient,
  params: { userId: string; productId: string },
) {
  const activeProduct = await prisma.product.findFirst({
    where: {
      id: params.productId,
      isActive: true,
      category: { isActive: true },
    },
    select: { id: true },
  });

  if (!activeProduct) {
    throw new AppError(
      404,
      'PRODUCT_NOT_FOUND',
      'Không tìm thấy sản phẩm hoặc sản phẩm đã ngừng kinh doanh.',
    );
  }

  const item = await prisma.wishlistItem.upsert({
    where: {
      userId_productId: {
        userId: params.userId,
        productId: params.productId,
      },
    },
    update: {},
    create: {
      userId: params.userId,
      productId: params.productId,
    },
    select: {
      id: true,
      productId: true,
      createdAt: true,
    },
  });

  return {
    item: {
      id: item.id,
      productId: item.productId,
      createdAt: item.createdAt.toISOString(),
    },
    saved: true,
  };
}

/**
 * Idempotently removes a product from user's wishlist.
 */
export async function removeWishlistItem(
  prisma: PrismaClient,
  params: { userId: string; productId: string },
) {
  await prisma.wishlistItem.deleteMany({
    where: {
      userId: params.userId,
      productId: params.productId,
    },
  });

  return {
    productId: params.productId,
    removed: true,
  };
}

/**
 * Merges guest wishlist productIds into user's wishlist, filtering to active products
 * and skipping duplicates.
 */
export async function mergeWishlistItems(
  prisma: PrismaClient,
  params: { userId: string; productIds: string[] },
) {
  const uniqueIds = Array.from(new Set(params.productIds));

  if (uniqueIds.length > 0) {
    const activeProducts = await prisma.product.findMany({
      where: {
        id: { in: uniqueIds },
        isActive: true,
        category: { isActive: true },
      },
      select: { id: true },
    });

    if (activeProducts.length > 0) {
      await prisma.wishlistItem.createMany({
        data: activeProducts.map((p) => ({
          userId: params.userId,
          productId: p.id,
        })),
        skipDuplicates: true,
      });
    }
  }

  return getUserWishlist(prisma, params.userId);
}
