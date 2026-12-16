import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { SITE_CONFIG } from '../../config/site-config';
import { AppError } from '../../middleware/error-handler';
import { validateQuery } from '../../middleware/validate';
import { productReviewsRouter } from '../reviews/reviews.router';
import { getRecommendedTogetherProducts } from './recommendations.helper';
import {
  EMPTY_REVIEW_SUMMARY,
  fetchProductReviewSummaries,
  fetchSingleProductReviewSummary,
} from './review-summary.helper';

export const productsRouter = Router();

productsRouter.use('/', productReviewsRouter);

const BooleanStringSchema = z.enum(['true', 'false']).transform((v) => v === 'true');

const ListProductsQuerySchema = z
  .object({
    category: z.string().trim().min(1).max(120).optional(),
    q: z.string().trim().max(100).optional(),
    minPrice: z.coerce.number().int().min(0).optional(),
    maxPrice: z.coerce.number().int().min(0).optional(),
    inStock: BooleanStringSchema.optional(),
    featured: BooleanStringSchema.optional(),
    isNew: BooleanStringSchema.optional(),
    sort: z.enum(['newest', 'price_asc', 'price_desc', 'featured']).default('featured'),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(SITE_CONFIG.limits.maxPageSize)
      .default(12),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.minPrice !== undefined &&
      data.maxPrice !== undefined &&
      data.maxPrice < data.minPrice
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['maxPrice'],
        message: 'maxPrice phải lớn hơn hoặc bằng minPrice.',
      });
    }
  });

type ListProductsQuery = z.infer<typeof ListProductsQuerySchema>;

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

productsRouter.get('/', validateQuery(ListProductsQuerySchema), async (_req, res) => {
  const query = res.locals.validatedQuery as ListProductsQuery;

  const andConditions: Prisma.ProductWhereInput[] = [
    { isActive: true },
    { category: { isActive: true } },
  ];

  if (query.category) {
    andConditions.push({ category: { isActive: true, slug: query.category } });
  }

  if (query.q && query.q.length > 0) {
    andConditions.push({
      OR: [
        { name: { contains: query.q, mode: 'insensitive' } },
        { shortDescription: { contains: query.q, mode: 'insensitive' } },
        { sku: { contains: query.q, mode: 'insensitive' } },
      ],
    });
  }

  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    andConditions.push({
      price: {
        ...(query.minPrice !== undefined ? { gte: query.minPrice } : {}),
        ...(query.maxPrice !== undefined ? { lte: query.maxPrice } : {}),
      },
    });
  }

  if (query.featured !== undefined) {
    andConditions.push({ isFeatured: query.featured });
  }

  if (query.isNew !== undefined) {
    andConditions.push({ isNew: query.isNew });
  }

  if (query.inStock !== undefined) {
    const inStockCondition: Prisma.ProductWhereInput = {
      OR: [
        { hasVariants: false, stockQuantity: { gt: 0 } },
        {
          hasVariants: true,
          variants: { some: { isActive: true, stockQuantity: { gt: 0 } } },
        },
      ],
    };
    andConditions.push(query.inStock ? inStockCondition : { NOT: inStockCondition });
  }

  const where: Prisma.ProductWhereInput = { AND: andConditions };

  let orderBy: Prisma.ProductOrderByWithRelationInput[];
  switch (query.sort) {
    case 'newest':
      orderBy = [{ createdAt: 'desc' }, { id: 'asc' }];
      break;
    case 'price_asc':
      orderBy = [{ price: 'asc' }, { id: 'asc' }];
      break;
    case 'price_desc':
      orderBy = [{ price: 'desc' }, { id: 'asc' }];
      break;
    case 'featured':
    default:
      orderBy = [{ isFeatured: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }];
      break;
  }

  const skip = (query.page - 1) * query.pageSize;

  const [total, products] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({
      where,
      orderBy,
      skip,
      take: query.pageSize,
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
          select: { stockQuantity: true },
        },
      },
    }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
  const reviewSummaries = await fetchProductReviewSummaries(
    prisma,
    products.map((p) => p.id),
  );

  res.status(200).json({
    items: products.map((p) => {
      const reviewSummary = reviewSummaries.get(p.id) ?? EMPTY_REVIEW_SUMMARY;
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
        totalStock: computeTotalStock(p),
        isFeatured: p.isFeatured,
        isNew: p.isNew,
        category: p.category,
        avgRating: reviewSummary.avgRating,
        reviewCount: reviewSummary.totalReviews,
        reviewSummary,
      };
    }),
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages,
  });
});

productsRouter.get('/:slug', async (req, res) => {
  const { slug } = req.params;

  const product = await prisma.product.findFirst({
    where: {
      slug,
      isActive: true,
      category: { isActive: true },
    },
    include: {
      category: {
        select: { id: true, name: true, slug: true },
      },
      images: {
        orderBy: { sortOrder: 'asc' },
        select: { id: true, imageUrl: true, altText: true, sortOrder: true },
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
  });

  if (!product) {
    throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm.');
  }

  const relatedRaw = await prisma.product.findMany({
    where: {
      categoryId: product.categoryId,
      id: { not: product.id },
      isActive: true,
      category: { isActive: true },
    },
    orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
    take: 4,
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
        select: { id: true, name: true, slug: true },
      },
      variants: {
        where: { isActive: true },
        select: { stockQuantity: true },
      },
    },
  });

  const [reviewSummary, relatedReviewSummaries, recommendedTogether] = await Promise.all([
    fetchSingleProductReviewSummary(prisma, product.id),
    fetchProductReviewSummaries(
      prisma,
      relatedRaw.map((rp) => rp.id),
    ),
    getRecommendedTogetherProducts(prisma, {
      excludeProductIds: [product.id],
      sourceCategorySlugs: [product.category.slug],
      limit: 3,
    }),
  ]);

  res.status(200).json({
    product: {
      id: product.id,
      name: product.name,
      slug: product.slug,
      sku: product.sku,
      brand: product.brand,
      shortDescription: product.shortDescription,
      description: product.description,
      thumbnailUrl: product.thumbnailUrl,
      price: product.price,
      compareAtPrice: product.compareAtPrice,
      ingredients: product.ingredients,
      benefits: product.benefits,
      volume: product.volume,
      packaging: product.packaging,
      usageGuide: product.usageGuide,
      storageGuide: product.storageGuide,
      origin: product.origin,
      hasVariants: product.hasVariants,
      stockQuantity: product.hasVariants ? null : product.stockQuantity,
      totalStock: computeTotalStock(product),
      category: product.category,
    },
    images: product.images,
    variants: product.variants.map((v) => ({
      id: v.id,
      name: v.name,
      sku: v.sku,
      colorHex: v.colorHex,
      imageUrl: v.imageUrl,
      priceOverride: v.priceOverride,
      effectivePrice: v.priceOverride ?? product.price,
      stockQuantity: v.stockQuantity,
    })),
    reviewSummary,
    recommendedTogether,
    relatedProducts: relatedRaw.map((rp) => {
      const rpReviewSummary = relatedReviewSummaries.get(rp.id) ?? EMPTY_REVIEW_SUMMARY;
      return {
        id: rp.id,
        name: rp.name,
        slug: rp.slug,
        sku: rp.sku,
        brand: rp.brand,
        shortDescription: rp.shortDescription,
        thumbnailUrl: rp.thumbnailUrl,
        price: rp.price,
        compareAtPrice: rp.compareAtPrice,
        hasVariants: rp.hasVariants,
        totalStock: computeTotalStock(rp),
        isFeatured: rp.isFeatured,
        isNew: rp.isNew,
        category: rp.category,
        avgRating: rpReviewSummary.avgRating,
        reviewCount: rpReviewSummary.totalReviews,
        reviewSummary: rpReviewSummary,
      };
    }),
  });
});
