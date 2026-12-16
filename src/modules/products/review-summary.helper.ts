import type { PrismaClient } from '@prisma/client';

export interface ProductReviewSummary {
  avgRating: number;
  totalReviews: number;
}

export interface ProductDetailedReviewSummary extends ProductReviewSummary {
  breakdown: Record<1 | 2 | 3 | 4 | 5, number>;
}

export const EMPTY_REVIEW_SUMMARY: ProductReviewSummary = {
  avgRating: 0,
  totalReviews: 0,
};

/**
 * Batch-fetches visible review summaries (avgRating, totalReviews) for a list of products.
 */
export async function fetchProductReviewSummaries(
  prisma: PrismaClient,
  productIds: string[],
): Promise<Map<string, ProductReviewSummary>> {
  const result = new Map<string, ProductReviewSummary>();
  if (productIds.length === 0) {
    return result;
  }

  const grouped = await prisma.productReview.groupBy({
    by: ['productId'],
    where: {
      productId: { in: productIds },
      isVisible: true,
    },
    _avg: { rating: true },
    _count: { rating: true },
  });

  for (const row of grouped) {
    const totalReviews = row._count.rating;
    const rawAvg = row._avg.rating ?? 0;
    const avgRating = totalReviews > 0 ? Math.round(rawAvg * 10) / 10 : 0;
    result.set(row.productId, { avgRating, totalReviews });
  }

  return result;
}

/**
 * Fetches visible review summary with 1..5 star breakdown for a single product.
 */
export async function fetchSingleProductReviewSummary(
  prisma: PrismaClient,
  productId: string,
): Promise<ProductDetailedReviewSummary> {
  const groups = await prisma.productReview.groupBy({
    by: ['rating'],
    where: {
      productId,
      isVisible: true,
    },
    _count: { rating: true },
  });

  const breakdown: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let totalReviews = 0;
  let ratingSum = 0;

  for (const row of groups) {
    if (row.rating >= 1 && row.rating <= 5) {
      const star = row.rating as 1 | 2 | 3 | 4 | 5;
      breakdown[star] = row._count.rating;
      totalReviews += row._count.rating;
      ratingSum += star * row._count.rating;
    }
  }

  const avgRating = totalReviews > 0 ? Math.round((ratingSum / totalReviews) * 10) / 10 : 0;

  return {
    avgRating,
    totalReviews,
    breakdown,
  };
}
