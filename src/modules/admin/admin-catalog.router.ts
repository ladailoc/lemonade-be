import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { withPgTransactionRetry } from '../../lib/pg-retry';
import { AppError } from '../../middleware/error-handler';
import { validateBody } from '../../middleware/validate';
import { getDbNow } from '../payments/payment-expiration.service';
import { recordAdminAuditLog } from './audit.helper';

export const adminCatalogRouter = Router();

// --- PRODUCTS (#3) ---

const ProductBodySchema = z
  .object({
    categoryId: z.string().uuid(),
    name: z.string().trim().min(2).max(200),
    slug: z.string().trim().min(2).max(200).regex(/^[a-z0-9-]+$/),
    sku: z.string().trim().min(2).max(80),
    brand: z.string().trim().min(1).max(80).default('LEMONADE'),
    shortDescription: z.string().trim().min(5).max(1000),
    description: z.string().trim().min(5).max(5000),
    thumbnailUrl: z.string().trim().min(1).max(500),
    price: z.number().int().positive(),
    compareAtPrice: z.number().int().positive().nullable().optional(),
    ingredients: z.string().trim().max(2000).nullable().optional(),
    benefits: z.string().trim().max(2000).nullable().optional(),
    volume: z.string().trim().max(80).nullable().optional(),
    packaging: z.string().trim().max(160).nullable().optional(),
    usageGuide: z.string().trim().max(2000).nullable().optional(),
    storageGuide: z.string().trim().max(1000).nullable().optional(),
    origin: z.string().trim().max(100).nullable().optional(),
    hasVariants: z.boolean().default(false),
    stockQuantity: z.number().int().min(0).nullable().optional(),
    isFeatured: z.boolean().default(false),
    isNew: z.boolean().default(false),
    isActive: z.boolean().default(true),
  })
  .strict();

const VariantBodySchema = z
  .object({
    productId: z.string().uuid(),
    name: z.string().trim().min(1).max(120),
    sku: z.string().trim().min(2).max(80),
    colorHex: z.string().trim().max(16).nullable().optional(),
    imageUrl: z.string().trim().max(500).nullable().optional(),
    priceOverride: z.number().int().positive().nullable().optional(),
    stockQuantity: z.number().int().min(0),
    isActive: z.boolean().default(true),
  })
  .strict();

const SetRecommendationsBodySchema = z
  .object({
    recommendedProductIds: z.array(z.string().uuid()).max(6),
  })
  .strict();

adminCatalogRouter.get('/products', async (_req, res) => {
  const [products, heldRows] = await Promise.all([
    prisma.product.findMany({
      orderBy: [{ createdAt: 'desc' }, { name: 'asc' }],
      include: {
        category: { select: { id: true, name: true, slug: true } },
        variants: { orderBy: { sku: 'asc' } },
      },
    }),
    prisma.inventoryReservation.groupBy({
      by: ['productId', 'variantId'],
      where: { status: 'HELD' },
      _sum: { quantity: true },
    }),
  ]);

  const heldProductMap = new Map<string, number>();
  const heldVariantMap = new Map<string, number>();

  for (const row of heldRows) {
    const qty = row._sum.quantity ?? 0;
    heldProductMap.set(row.productId, (heldProductMap.get(row.productId) ?? 0) + qty);
    if (row.variantId) {
      heldVariantMap.set(row.variantId, (heldVariantMap.get(row.variantId) ?? 0) + qty);
    }
  }

  res.status(200).json({
    items: products.map((p) => ({
      id: p.id,
      categoryId: p.categoryId,
      category: p.category,
      name: p.name,
      slug: p.slug,
      sku: p.sku,
      brand: p.brand,
      shortDescription: p.shortDescription,
      description: p.description,
      thumbnailUrl: p.thumbnailUrl,
      price: p.price,
      compareAtPrice: p.compareAtPrice,
      hasVariants: p.hasVariants,
      stockQuantity: p.hasVariants ? null : p.stockQuantity,
      totalAvailableStock: p.hasVariants
        ? p.variants.reduce((sum, v) => sum + (v.isActive ? v.stockQuantity : 0), 0)
        : (p.stockQuantity ?? 0),
      heldQuantity: heldProductMap.get(p.id) ?? 0,
      isFeatured: p.isFeatured,
      isNew: p.isNew,
      isActive: p.isActive,
      variants: p.variants.map((v) => ({
        id: v.id,
        name: v.name,
        sku: v.sku,
        colorHex: v.colorHex,
        imageUrl: v.imageUrl,
        priceOverride: v.priceOverride,
        stockQuantity: v.stockQuantity,
        heldQuantity: heldVariantMap.get(v.id) ?? 0,
        isActive: v.isActive,
      })),
    })),
  });
});

adminCatalogRouter.post('/products', validateBody(ProductBodySchema), async (req, res) => {
  const body = req.body as z.infer<typeof ProductBodySchema>;
  const adminUserId = req.user!.id;

  if (body.compareAtPrice && body.compareAtPrice < body.price) {
    throw new AppError(400, 'INVALID_PRICE', 'Giá gốc phải lớn hơn hoặc bằng giá bán.');
  }
  if (body.hasVariants && body.stockQuantity !== null && body.stockQuantity !== undefined) {
    throw new AppError(400, 'INVALID_STOCK_SOURCE', 'Sản phẩm có biến thể quản lý tồn kho theo từng biến thể.');
  }
  if (!body.hasVariants && (body.stockQuantity === null || body.stockQuantity === undefined)) {
    throw new AppError(400, 'STOCK_REQUIRED', 'Sản phẩm không biến thể cần nhập số lượng tồn kho.');
  }

  try {
    const created = await withPgTransactionRetry(prisma, async (tx) => {
      const prod = await tx.product.create({
        data: {
          ...body,
          stockQuantity: body.hasVariants ? null : (body.stockQuantity ?? 0),
          images: {
            create: [{ imageUrl: body.thumbnailUrl, altText: body.name, sortOrder: 1 }],
          },
        },
      });
      await recordAdminAuditLog(tx, {
        adminUserId,
        action: 'PRODUCT_CREATE',
        entityType: 'PRODUCT',
        entityId: prod.id,
        changeSummary: { sku: prod.sku, name: prod.name, price: prod.price },
      });
      return prod;
    });
    res.status(201).json({ product: created });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError(409, 'DUPLICATE_SLUG_OR_SKU', 'Slug hoặc SKU sản phẩm đã tồn tại.');
    }
    throw err;
  }
});

adminCatalogRouter.patch(
  '/products/:id',
  validateBody(ProductBodySchema.partial()),
  async (req, res) => {
    const id = req.params.id ?? '';
    const body = req.body as Partial<z.infer<typeof ProductBodySchema>>;
    const adminUserId = req.user!.id;

    const updated = await withPgTransactionRetry(prisma, async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string; has_variants: boolean; price: number }>>`
        SELECT id, has_variants, price FROM products WHERE id = ${id}::uuid FOR UPDATE
      `;
      const row = locked[0];
      if (!row) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm.');
      }

      const nextPrice = body.price ?? row.price;
      if (body.compareAtPrice !== undefined && body.compareAtPrice !== null && body.compareAtPrice < nextPrice) {
        throw new AppError(400, 'INVALID_PRICE', 'Giá gốc phải lớn hơn hoặc bằng giá bán.');
      }
      const nextHasVariants = body.hasVariants ?? row.has_variants;
      if (nextHasVariants && body.stockQuantity !== undefined && body.stockQuantity !== null) {
        throw new AppError(400, 'INVALID_STOCK_SOURCE', 'Sản phẩm có biến thể quản lý tồn kho theo biến thể.');
      }

      const prod = await tx.product.update({
        where: { id },
        data: {
          ...body,
          ...(nextHasVariants ? { stockQuantity: null } : {}),
        },
      });

      await recordAdminAuditLog(tx, {
        adminUserId,
        action: 'PRODUCT_UPDATE',
        entityType: 'PRODUCT',
        entityId: id,
        changeSummary: { updatedFields: Object.keys(body) },
      });
      return prod;
    });

    res.status(200).json({ product: updated });
  },
);

adminCatalogRouter.delete('/products/:id', async (req, res) => {
  const id = req.params.id ?? '';
  const adminUserId = req.user!.id;

  const existing = await prisma.product.findUnique({
    where: { id },
    select: {
      id: true,
      sku: true,
      _count: { select: { orderItems: true, inventoryReservations: true } },
    },
  });
  if (!existing) {
    throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm.');
  }

  if (existing._count.orderItems > 0 || existing._count.inventoryReservations > 0) {
    throw new AppError(
      409,
      'PRODUCT_HAS_ORDERS',
      'Không thể xóa cứng sản phẩm đã có lịch sử đơn hàng. Vui lòng chuyển sang trạng thái Ngừng bán (isActive=false).',
    );
  }

  await withPgTransactionRetry(prisma, async (tx) => {
    await tx.product.delete({ where: { id } });
    await recordAdminAuditLog(tx, {
      adminUserId,
      action: 'PRODUCT_DELETE',
      entityType: 'PRODUCT',
      entityId: id,
      changeSummary: { sku: existing.sku },
    });
  });

  res.status(200).json({ deleted: true });
});

adminCatalogRouter.post('/variants', validateBody(VariantBodySchema), async (req, res) => {
  const body = req.body as z.infer<typeof VariantBodySchema>;
  const adminUserId = req.user!.id;

  const created = await withPgTransactionRetry(prisma, async (tx) => {
    const prod = await tx.product.findUnique({ where: { id: body.productId } });
    if (!prod || !prod.hasVariants) {
      throw new AppError(400, 'INVALID_PRODUCT', 'Sản phẩm không tồn tại hoặc không hỗ trợ biến thể.');
    }
    const variant = await tx.productVariant.create({ data: body });
    await recordAdminAuditLog(tx, {
      adminUserId,
      action: 'VARIANT_CREATE',
      entityType: 'PRODUCT_VARIANT',
      entityId: variant.id,
      changeSummary: { productId: body.productId, sku: variant.sku, stockQuantity: variant.stockQuantity },
    });
    return variant;
  });

  res.status(201).json({ variant: created });
});

adminCatalogRouter.patch(
  '/variants/:id',
  validateBody(VariantBodySchema.omit({ productId: true }).partial()),
  async (req, res) => {
    const id = req.params.id ?? '';
    const body = req.body as Partial<Omit<z.infer<typeof VariantBodySchema>, 'productId'>>;
    const adminUserId = req.user!.id;

    const updated = await withPgTransactionRetry(prisma, async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM product_variants WHERE id = ${id}::uuid FOR UPDATE
      `;
      if (!locked[0]) {
        throw new AppError(404, 'VARIANT_NOT_FOUND', 'Không tìm thấy biến thể sản phẩm.');
      }
      const variant = await tx.productVariant.update({ where: { id }, data: body });
      await recordAdminAuditLog(tx, {
        adminUserId,
        action: 'VARIANT_UPDATE',
        entityType: 'PRODUCT_VARIANT',
        entityId: id,
        changeSummary: { updatedFields: Object.keys(body) },
      });
      return variant;
    });

    res.status(200).json({ variant: updated });
  },
);

adminCatalogRouter.put(
  '/products/:id/recommendations',
  validateBody(SetRecommendationsBodySchema),
  async (req, res) => {
    const id = req.params.id ?? '';
    const { recommendedProductIds } = req.body as z.infer<typeof SetRecommendationsBodySchema>;
    const adminUserId = req.user!.id;

    const cleanIds = Array.from(new Set(recommendedProductIds)).filter((rid) => rid !== id);

    await withPgTransactionRetry(prisma, async (tx) => {
      await tx.productRecommendation.deleteMany({ where: { productId: id } });
      if (cleanIds.length > 0) {
        await tx.productRecommendation.createMany({
          data: cleanIds.map((rid, idx) => ({
            productId: id,
            recommendedProductId: rid,
            recommendationType: 'COMPLEMENTARY',
            sortOrder: idx + 1,
            isActive: true,
          })),
          skipDuplicates: true,
        });
      }
      await recordAdminAuditLog(tx, {
        adminUserId,
        action: 'PRODUCT_RECOMMENDATIONS_UPDATE',
        entityType: 'PRODUCT',
        entityId: id,
        changeSummary: { count: cleanIds.length },
      });
    });

    res.status(200).json({ updated: true, count: cleanIds.length });
  },
);

// --- CATEGORIES (#4) ---

const CategoryBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    slug: z.string().trim().min(2).max(120).regex(/^[a-z0-9-]+$/),
    description: z.string().trim().max(1000).nullable().optional(),
    imageUrl: z.string().trim().max(500).nullable().optional(),
    sortOrder: z.number().int().min(0).default(0),
    isActive: z.boolean().default(true),
  })
  .strict();

adminCatalogRouter.get('/categories', async (_req, res) => {
  const categories = await prisma.category.findMany({
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    include: { _count: { select: { products: true } } },
  });
  res.status(200).json({
    items: categories.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      description: c.description,
      imageUrl: c.imageUrl,
      sortOrder: c.sortOrder,
      isActive: c.isActive,
      productCount: c._count.products,
    })),
  });
});

adminCatalogRouter.post('/categories', validateBody(CategoryBodySchema), async (req, res) => {
  const body = req.body as z.infer<typeof CategoryBodySchema>;
  const adminUserId = req.user!.id;

  const created = await withPgTransactionRetry(prisma, async (tx) => {
    const cat = await tx.category.create({ data: body });
    await recordAdminAuditLog(tx, {
      adminUserId,
      action: 'CATEGORY_CREATE',
      entityType: 'CATEGORY',
      entityId: cat.id,
      changeSummary: { slug: cat.slug, name: cat.name },
    });
    return cat;
  });

  res.status(201).json({ category: created });
});

adminCatalogRouter.patch(
  '/categories/:id',
  validateBody(CategoryBodySchema.partial()),
  async (req, res) => {
    const id = req.params.id ?? '';
    const body = req.body as Partial<z.infer<typeof CategoryBodySchema>>;
    const adminUserId = req.user!.id;

    const updated = await withPgTransactionRetry(prisma, async (tx) => {
      const cat = await tx.category.update({ where: { id }, data: body });
      await recordAdminAuditLog(tx, {
        adminUserId,
        action: 'CATEGORY_UPDATE',
        entityType: 'CATEGORY',
        entityId: id,
        changeSummary: { updatedFields: Object.keys(body) },
      });
      return cat;
    });

    res.status(200).json({ category: updated });
  },
);

adminCatalogRouter.delete('/categories/:id', async (req, res) => {
  const id = req.params.id ?? '';
  const adminUserId = req.user!.id;

  const existing = await prisma.category.findUnique({
    where: { id },
    include: { _count: { select: { products: true } } },
  });
  if (!existing) {
    throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Không tìm thấy danh mục.');
  }
  if (existing._count.products > 0) {
    throw new AppError(
      409,
      'CATEGORY_HAS_PRODUCTS',
      'Không thể xóa danh mục đang chứa sản phẩm.',
    );
  }

  await withPgTransactionRetry(prisma, async (tx) => {
    await tx.category.delete({ where: { id } });
    await recordAdminAuditLog(tx, {
      adminUserId,
      action: 'CATEGORY_DELETE',
      entityType: 'CATEGORY',
      entityId: id,
      changeSummary: { slug: existing.slug },
    });
  });

  res.status(200).json({ deleted: true });
});

// --- COUPONS (#5) ---

const CouponCreateSchema = z
  .object({
    code: z.string().trim().min(3).max(40),
    name: z.string().trim().min(2).max(140),
    description: z.string().trim().max(500).nullable().optional(),
    discountType: z.enum(['PERCENT', 'FIXED', 'SHIPPING']),
    discountValue: z.number().int().positive(),
    maxDiscountAmount: z.number().int().positive().nullable().optional(),
    minOrderAmount: z.number().int().min(0).default(0),
    usageLimit: z.number().int().min(1),
    perUserLimit: z.number().int().min(1).default(1),
    isPublic: z.boolean().default(true),
    memberOnly: z.boolean().default(false),
    firstOrderOnly: z.boolean().default(false),
    isActive: z.boolean().default(true),
    startsAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
    notifyUsers: z.boolean().optional(),
  })
  .strict();

const CouponPatchSchema = CouponCreateSchema.omit({ code: true, notifyUsers: true }).partial();

adminCatalogRouter.get('/coupons', async (_req, res) => {
  const coupons = await prisma.coupon.findMany({
    orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
  });
  res.status(200).json({
    items: coupons.map((c) => ({
      ...c,
      startsAt: c.startsAt.toISOString(),
      expiresAt: c.expiresAt.toISOString(),
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    })),
  });
});

adminCatalogRouter.post('/coupons', validateBody(CouponCreateSchema), async (req, res) => {
  const body = req.body as z.infer<typeof CouponCreateSchema>;
  const adminUserId = req.user!.id;
  const startsAt = new Date(body.startsAt);
  const expiresAt = new Date(body.expiresAt);

  if (expiresAt <= startsAt) {
    throw new AppError(400, 'INVALID_DATES', 'Thời gian hết hạn phải sau thời gian bắt đầu.');
  }
  if (body.discountType === 'PERCENT' && body.discountValue > 100) {
    throw new AppError(400, 'INVALID_DISCOUNT', 'Phần trăm giảm giá tối đa là 100%.');
  }

  const normalizedCode = body.code.trim().toUpperCase();

  try {
    const created = await withPgTransactionRetry(prisma, async (tx) => {
      const dbNow = await getDbNow(tx);
      const coupon = await tx.coupon.create({
        data: {
          code: normalizedCode,
          name: body.name,
          description: body.description ?? null,
          discountType: body.discountType,
          discountValue: body.discountValue,
          maxDiscountAmount: body.maxDiscountAmount ?? null,
          minOrderAmount: body.minOrderAmount,
          usageLimit: body.usageLimit,
          perUserLimit: body.perUserLimit,
          isPublic: body.isPublic,
          memberOnly: body.memberOnly,
          firstOrderOnly: body.firstOrderOnly,
          isActive: body.isActive,
          startsAt,
          expiresAt,
        },
      });

      if (body.notifyUsers && coupon.isActive && coupon.isPublic) {
        const activeUsers = await tx.user.findMany({
          where: { isActive: true, role: 'CUSTOMER' },
          select: { id: true },
        });
        if (activeUsers.length > 0) {
          await tx.notification.createMany({
            data: activeUsers.map((u) => ({
              userId: u.id,
              type: 'PROMOTION',
              title: `Mã ưu đãi mới: ${coupon.code}`,
              message: `${coupon.name}. Khám phá ngay tại Trung tâm Ưu đãi LEMONADE.`,
              referenceType: 'COUPON',
              referenceId: coupon.code,
              actionUrl: '/promotions',
              eventKey: `promo_coupon_${coupon.id}`,
              createdAt: dbNow,
            })),
            skipDuplicates: true,
          });
        }
      }

      await recordAdminAuditLog(tx, {
        adminUserId,
        action: 'COUPON_CREATE',
        entityType: 'COUPON',
        entityId: coupon.id,
        changeSummary: { code: coupon.code, usageLimit: coupon.usageLimit },
        createdAt: dbNow,
      });

      return coupon;
    });

    res.status(201).json({
      coupon: {
        ...created,
        startsAt: created.startsAt.toISOString(),
        expiresAt: created.expiresAt.toISOString(),
      },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError(409, 'DUPLICATE_COUPON_CODE', 'Mã giảm giá đã tồn tại.');
    }
    throw err;
  }
});

adminCatalogRouter.patch('/coupons/:id', validateBody(CouponPatchSchema), async (req, res) => {
  const id = req.params.id ?? '';
  const body = req.body as z.infer<typeof CouponPatchSchema>;
  const adminUserId = req.user!.id;

  const updated = await withPgTransactionRetry(prisma, async (tx) => {
    const locked = await tx.$queryRaw<
      Array<{ id: string; used_count: number; starts_at: Date; expires_at: Date }>
    >`
      SELECT id, used_count, starts_at, expires_at
      FROM coupons WHERE id = ${id}::uuid FOR UPDATE
    `;
    const row = locked[0];
    if (!row) {
      throw new AppError(404, 'COUPON_NOT_FOUND', 'Không tìm thấy mã giảm giá.');
    }

    if (body.usageLimit !== undefined && body.usageLimit < row.used_count) {
      throw new AppError(
        400,
        'USAGE_LIMIT_BELOW_USED_COUNT',
        `Giới hạn lượt sử dụng (${body.usageLimit}) không thể nhỏ hơn số lượt đã sử dụng (${row.used_count}).`,
      );
    }

    const nextStarts = body.startsAt ? new Date(body.startsAt) : row.starts_at;
    const nextExpires = body.expiresAt ? new Date(body.expiresAt) : row.expires_at;
    if (nextExpires <= nextStarts) {
      throw new AppError(400, 'INVALID_DATES', 'Thời gian hết hạn phải sau thời gian bắt đầu.');
    }

    const coupon = await tx.coupon.update({
      where: { id },
      data: {
        ...body,
        ...(body.startsAt ? { startsAt: nextStarts } : {}),
        ...(body.expiresAt ? { expiresAt: nextExpires } : {}),
      },
    });

    await recordAdminAuditLog(tx, {
      adminUserId,
      action: 'COUPON_UPDATE',
      entityType: 'COUPON',
      entityId: id,
      changeSummary: { updatedFields: Object.keys(body) },
    });

    return coupon;
  });

  res.status(200).json({
    coupon: {
      ...updated,
      startsAt: updated.startsAt.toISOString(),
      expiresAt: updated.expiresAt.toISOString(),
    },
  });
});
