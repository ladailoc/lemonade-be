import type { PrismaClient } from '@prisma/client';
import { EMPTY_REVIEW_SUMMARY, fetchProductReviewSummaries } from './review-summary.helper';

const COMPLEMENTARY_CATEGORY_MAP: Record<string, string[]> = {
  'son-moi': ['trang-diem-mat', 'chong-nang-duong-da', 'tay-trang-lam-sach'],
  'trang-diem-mat': ['son-moi', 'dung-cu-trang-diem', 'chong-nang-duong-da'],
  'trang-diem-mat-eye': ['dung-cu-trang-diem', 'tay-trang-lam-sach', 'son-moi'],
  'chong-nang-duong-da': ['trang-diem-mat', 'tay-trang-lam-sach', 'son-moi'],
  'tay-trang-lam-sach': ['chong-nang-duong-da', 'dung-cu-trang-diem', 'trang-diem-mat-eye'],
  'dung-cu-trang-diem': ['trang-diem-mat', 'trang-diem-mat-eye', 'tay-trang-lam-sach'],
};

const REC_PRODUCT_SELECT = {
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
    select: { id: true, name: true, slug: true, isActive: true },
  },
  variants: {
    where: { isActive: true },
    orderBy: { sku: 'asc' as const },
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
};

function computeStock(p: {
  hasVariants: boolean;
  stockQuantity: number | null;
  variants: Array<{ stockQuantity: number }>;
}): number {
  if (p.hasVariants) {
    return p.variants.reduce((sum, v) => sum + Math.max(0, v.stockQuantity), 0);
  }
  return Math.max(0, p.stockQuantity ?? 0);
}

export async function getRecommendedTogetherProducts(
  prisma: PrismaClient,
  params: {
    excludeProductIds: string[];
    sourceCategorySlugs: string[];
    limit?: number;
  },
) {
  const limit = Math.min(4, Math.max(2, params.limit ?? 3));
  const excludeSet = new Set(params.excludeProductIds);

  // 1. Admin-curated ProductRecommendation links first
  const curated = await prisma.productRecommendation.findMany({
    where: {
      productId: { in: params.excludeProductIds },
      isActive: true,
      recommendedProduct: {
        id: { notIn: params.excludeProductIds },
        isActive: true,
        category: { isActive: true },
      },
    },
    orderBy: { sortOrder: 'asc' },
    take: limit * 2,
    select: {
      recommendedProduct: { select: REC_PRODUCT_SELECT },
    },
  });

  const picked: Array<typeof curated[number]['recommendedProduct']> = [];
  for (const row of curated) {
    const p = row.recommendedProduct;
    if (excludeSet.has(p.id)) continue;
    if (computeStock(p) <= 0) continue;
    excludeSet.add(p.id);
    picked.push(p);
    if (picked.length >= limit) break;
  }

  // 2. Complementary category fallback (active + in-stock only)
  if (picked.length < limit) {
    const targetCategorySlugs = new Set<string>();
    for (const slug of params.sourceCategorySlugs) {
      for (const comp of COMPLEMENTARY_CATEGORY_MAP[slug] ?? []) {
        targetCategorySlugs.add(comp);
      }
    }

    const fallbackRows = await prisma.product.findMany({
      where: {
        id: { notIn: Array.from(excludeSet) },
        isActive: true,
        category: {
          isActive: true,
          ...(targetCategorySlugs.size > 0
            ? { slug: { in: Array.from(targetCategorySlugs) } }
            : {}),
        },
      },
      orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
      take: limit * 3,
      select: REC_PRODUCT_SELECT,
    });

    for (const p of fallbackRows) {
      if (excludeSet.has(p.id)) continue;
      if (computeStock(p) <= 0) continue;
      excludeSet.add(p.id);
      picked.push(p);
      if (picked.length >= limit) break;
    }
  }

  const summaries = await fetchProductReviewSummaries(
    prisma,
    picked.map((p) => p.id),
  );

  return picked.map((p) => {
    const reviewSummary = summaries.get(p.id) ?? EMPTY_REVIEW_SUMMARY;
    return {
      id: p.id,
      name: p.name,
      slug: p.slug,
      sku: p.sku,
      brand: p.brand,
      shortDescription: p.shortDescription,
      thumbnailUrl: p.thumbnailUrl,
      price: p.price,
      compareAtPrice: p.compareAtPrice,
      hasVariants: p.hasVariants,
      totalStock: computeStock(p),
      isFeatured: p.isFeatured,
      isNew: p.isNew,
      category: {
        id: p.category.id,
        name: p.category.name,
        slug: p.category.slug,
      },
      variants: p.variants.map((v) => ({
        ...v,
        effectivePrice: v.priceOverride ?? p.price,
      })),
      avgRating: reviewSummary.avgRating,
      reviewCount: reviewSummary.totalReviews,
      reviewSummary,
    };
  });
}
