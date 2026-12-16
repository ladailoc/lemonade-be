import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error-handler';
import { requireAuth } from '../../middleware/jwt-auth';
import { reviewCreateLimiter } from '../../middleware/rate-limit';
import { validateBody, validateQuery } from '../../middleware/validate';
import { fetchSingleProductReviewSummary } from '../products/review-summary.helper';

export const productReviewsRouter = Router();
export const reviewsRouter = Router();

const ListReviewsQuerySchema = z.object({
  rating: z.coerce.number().int().min(1).max(5).optional(),
  verifiedOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(10),
});

const UpsertReviewBodySchema = z
  .object({
    rating: z.number().int().min(1).max(5),
    title: z
      .union([z.string().trim().max(120), z.literal('')])
      .optional()
      .transform((val) => (val === '' ? undefined : val)),
    comment: z
      .string()
      .trim()
      .min(5, 'Nội dung đánh giá phải có ít nhất 5 ký tự.')
      .max(1000, 'Nội dung đánh giá tối đa 1000 ký tự.'),
  })
  .strict();

reviewsRouter.get('/highlights', async (_req, res) => {
  const rows = await prisma.productReview.findMany({
    where: {
      isVisible: true,
      isVerifiedPurchase: true,
      product: { isActive: true, category: { isActive: true } },
    },
    orderBy: [{ rating: 'desc' }, { createdAt: 'desc' }],
    take: 6,
    select: {
      id: true,
      rating: true,
      title: true,
      comment: true,
      isVerifiedPurchase: true,
      createdAt: true,
      user: { select: { fullName: true } },
      product: { select: { name: true, slug: true } },
    },
  });

  res.status(200).json({
    items: rows.map((r) => ({
      id: r.id,
      rating: r.rating,
      title: r.title,
      comment: r.comment,
      isVerifiedPurchase: r.isVerifiedPurchase,
      authorName: r.user.fullName,
      productName: r.product.name,
      productSlug: r.product.slug,
      createdAt: r.createdAt.toISOString(),
    })),
  });
});

async function resolveActiveProductBySlug(slug: string) {
  const product = await prisma.product.findFirst({
    where: { slug, isActive: true, category: { isActive: true } },
    select: { id: true, name: true, slug: true },
  });
  if (!product) {
    throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm.');
  }
  return product;
}

productReviewsRouter.get(
  '/:slug/reviews',
  validateQuery(ListReviewsQuerySchema),
  async (req, res) => {
    const product = await resolveActiveProductBySlug(req.params.slug ?? '');
    const { rating, verifiedOnly, page, pageSize } = res.locals.validatedQuery as z.infer<
      typeof ListReviewsQuerySchema
    >;

    const where = {
      productId: product.id,
      isVisible: true,
      ...(rating ? { rating } : {}),
      ...(verifiedOnly ? { isVerifiedPurchase: true } : {}),
    };

    const [total, rows, allVisibleRatings, summary] = await Promise.all([
      prisma.productReview.count({ where }),
      prisma.productReview.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          userId: true,
          rating: true,
          title: true,
          comment: true,
          isVerifiedPurchase: true,
          createdAt: true,
          updatedAt: true,
          user: { select: { fullName: true } },
        },
      }),
      prisma.productReview.groupBy({
        by: ['rating'],
        where: { productId: product.id, isVisible: true },
        _count: { _all: true },
      }),
      fetchSingleProductReviewSummary(prisma, product.id),
    ]);

    const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const row of allVisibleRatings) {
      distribution[row.rating] = row._count._all;
    }

    res.status(200).json({
      items: rows.map((r) => ({
        id: r.id,
        userId: r.userId,
        authorName: r.user.fullName,
        rating: r.rating,
        title: r.title,
        comment: r.comment,
        isVerifiedPurchase: r.isVerifiedPurchase,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
      summary: {
        ...summary,
        distribution,
      },
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  },
);

productReviewsRouter.post(
  '/:slug/reviews',
  requireAuth,
  reviewCreateLimiter,
  validateBody(UpsertReviewBodySchema),
  async (req, res) => {
    const userId = req.user!.id;
    const product = await resolveActiveProductBySlug(req.params.slug ?? '');
    const body = req.body as z.infer<typeof UpsertReviewBodySchema>;

    // Strictly require COMPLETED order owned by req.user.id containing this product (TC125)
    const completedOrder = await prisma.order.findFirst({
      where: {
        userId,
        orderStatus: 'COMPLETED',
        items: { some: { productId: product.id } },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });

    if (!completedOrder) {
      throw new AppError(
        403,
        'VERIFIED_PURCHASE_REQUIRED',
        'Chỉ khách hàng đã mua và hoàn thành đơn hàng chứa sản phẩm này mới có thể gửi đánh giá.',
      );
    }

    const existing = await prisma.productReview.findUnique({
      where: {
        productId_userId: { productId: product.id, userId },
      },
      select: { id: true },
    });

    if (existing) {
      throw new AppError(
        409,
        'REVIEW_ALREADY_EXISTS',
        'Bạn đã gửi đánh giá cho sản phẩm này rồi. Bạn có thể chỉnh sửa đánh giá hiện có.',
      );
    }

    const created = await prisma.productReview.create({
      data: {
        productId: product.id,
        userId,
        orderId: completedOrder.id,
        rating: body.rating,
        title: body.title ?? null,
        comment: body.comment,
        isVerifiedPurchase: true,
        isVisible: true,
      },
      include: { user: { select: { fullName: true } } },
    });

    const summary = await fetchSingleProductReviewSummary(prisma, product.id);

    res.status(201).json({
      review: {
        id: created.id,
        userId: created.userId,
        authorName: created.user.fullName,
        rating: created.rating,
        title: created.title,
        comment: created.comment,
        isVerifiedPurchase: created.isVerifiedPurchase,
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      },
      summary,
    });
  },
);

productReviewsRouter.patch(
  '/:slug/reviews',
  requireAuth,
  validateBody(UpsertReviewBodySchema.partial().refine((v) => v.rating !== undefined || v.comment !== undefined || v.title !== undefined, { message: 'Vui lòng cung cấp nội dung cần cập nhật.' })),
  async (req, res) => {
    const userId = req.user!.id;
    const product = await resolveActiveProductBySlug(req.params.slug ?? '');
    const body = req.body as Partial<z.infer<typeof UpsertReviewBodySchema>>;

    const existing = await prisma.productReview.findUnique({
      where: { productId_userId: { productId: product.id, userId } },
    });
    if (!existing) {
      throw new AppError(404, 'REVIEW_NOT_FOUND', 'Bạn chưa có đánh giá nào cho sản phẩm này.');
    }

    const updated = await prisma.productReview.update({
      where: { id: existing.id },
      data: {
        ...(body.rating !== undefined ? { rating: body.rating } : {}),
        ...(body.title !== undefined ? { title: body.title ?? null } : {}),
        ...(body.comment !== undefined ? { comment: body.comment } : {}),
      },
      include: { user: { select: { fullName: true } } },
    });

    const summary = await fetchSingleProductReviewSummary(prisma, product.id);
    res.status(200).json({
      review: {
        id: updated.id,
        userId: updated.userId,
        authorName: updated.user.fullName,
        rating: updated.rating,
        title: updated.title,
        comment: updated.comment,
        isVerifiedPurchase: updated.isVerifiedPurchase,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
      summary,
    });
  },
);

productReviewsRouter.delete('/:slug/reviews', requireAuth, async (req, res) => {
  const userId = req.user!.id;
  const product = await resolveActiveProductBySlug(req.params.slug ?? '');

  const existing = await prisma.productReview.findUnique({
    where: { productId_userId: { productId: product.id, userId } },
    select: { id: true },
  });
  if (!existing) {
    throw new AppError(404, 'REVIEW_NOT_FOUND', 'Bạn chưa có đánh giá nào cho sản phẩm này.');
  }

  await prisma.productReview.delete({ where: { id: existing.id } });
  const summary = await fetchSingleProductReviewSummary(prisma, product.id);
  res.status(200).json({ deleted: true, summary });
});
