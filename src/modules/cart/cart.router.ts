import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { SITE_CONFIG } from '../../config/site-config';
import { AppError } from '../../middleware/error-handler';
import { optionalAuth } from '../../middleware/jwt-auth';
import { validateBody } from '../../middleware/validate';
import { mergeOrderLineItems } from '../orders/line-items';
import { computeOrderPricing, computeShippingFee } from '../orders/pricing';
import { getDbNow } from '../payments/payment-expiration.service';

export const cartRouter = Router();

const CartValidateItemSchema = z
  .object({
    productId: z.string().uuid('productId phải là UUID hợp lệ.'),
    variantId: z.string().uuid('variantId phải là UUID hợp lệ.').nullable().optional(),
    quantity: z
      .number()
      .int()
      .min(1, 'Số lượng tối thiểu là 1.')
      .max(SITE_CONFIG.limits.maxLineQuantity, `Số lượng tối đa mỗi dòng là ${SITE_CONFIG.limits.maxLineQuantity}.`),
    expectedUnitPrice: z.number().int().positive().optional(),
  })
  .strict();

const CartValidateBodySchema = z
  .object({
    items: z
      .array(CartValidateItemSchema)
      .min(1, 'Giỏ hàng không được trống.')
      .max(SITE_CONFIG.limits.maxOrderItems),
    couponCode: z
      .union([z.string().trim().min(1).max(40), z.literal('')])
      .nullable()
      .optional()
      .transform((val) => (val === '' || val === null ? undefined : val)),
    expectedShippingFee: z.number().int().min(0).optional(),
    expectedTotalAmount: z.number().int().min(0).optional(),
  })
  .strict();

type CartLineStatus =
  | 'OK'
  | 'PRICE_CHANGED'
  | 'INSUFFICIENT_STOCK'
  | 'OUT_OF_STOCK'
  | 'INACTIVE'
  | 'INVALID_VARIANT';

cartRouter.post('/validate', optionalAuth, validateBody(CartValidateBodySchema), async (req, res) => {
  const body = req.body as z.infer<typeof CartValidateBodySchema>;
  const merged = mergeOrderLineItems(body.items);

  const productIds = Array.from(new Set(merged.map((m) => m.productId)));
  const variantIds = Array.from(
    new Set(merged.map((m) => m.variantId).filter((id): id is string => id !== null)),
  );

  const [products, variants] = await Promise.all([
    prisma.product.findMany({
      where: { id: { in: productIds } },
      select: {
        id: true,
        name: true,
        sku: true,
        thumbnailUrl: true,
        price: true,
        hasVariants: true,
        stockQuantity: true,
        isActive: true,
        category: { select: { isActive: true } },
      },
    }),
    variantIds.length > 0
      ? prisma.productVariant.findMany({
          where: { id: { in: variantIds } },
          select: {
            id: true,
            productId: true,
            name: true,
            sku: true,
            imageUrl: true,
            priceOverride: true,
            stockQuantity: true,
            isActive: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const productMap = new Map(products.map((p) => [p.id, p]));
  const variantMap = new Map(variants.map((v) => [v.id, v]));

  const warnings: string[] = [];
  let anyPriceChanged = false;
  let allLinesBuyable = true;

  const validatedItems: Array<{
    productId: string;
    variantId: string | null;
    productName: string;
    variantName: string | null;
    sku: string;
    thumbnailUrl: string;
    quantity: number;
    availableStock: number;
    unitPrice: number;
    lineTotal: number;
    isActive: boolean;
    status: CartLineStatus;
  }> = [];

  const pricedLines: Array<{ unitPrice: number; quantity: number }> = [];

  for (const line of merged) {
    const product = productMap.get(line.productId);
    if (!product) {
      allLinesBuyable = false;
      warnings.push(`Sản phẩm ${line.productId} không còn tồn tại.`);
      validatedItems.push({
        productId: line.productId,
        variantId: line.variantId,
        productName: 'Sản phẩm không khả dụng',
        variantName: null,
        sku: 'N/A',
        thumbnailUrl: '',
        quantity: line.quantity,
        availableStock: 0,
        unitPrice: line.expectedUnitPrice ?? 1,
        lineTotal: 0,
        isActive: false,
        status: 'INACTIVE',
      });
      continue;
    }

    if (product.hasVariants) {
      if (!line.variantId) {
        throw new AppError(
          400,
          'INVALID_VARIANT',
          `Sản phẩm "${product.name}" yêu cầu chọn phân loại hợp lệ.`,
        );
      }
      const variant = variantMap.get(line.variantId);
      if (!variant || variant.productId !== product.id) {
        throw new AppError(
          400,
          'INVALID_VARIANT',
          `Phân loại sản phẩm không hợp lệ hoặc không thuộc "${product.name}".`,
        );
      }

      const isActive = product.isActive && product.category.isActive && variant.isActive;
      const availableStock = variant.stockQuantity;
      const unitPrice = variant.priceOverride ?? product.price;
      const priceChanged =
        line.expectedUnitPrice !== undefined && line.expectedUnitPrice !== unitPrice;

      let status: CartLineStatus = 'OK';
      if (!isActive) {
        status = 'INACTIVE';
        allLinesBuyable = false;
        warnings.push(`"${product.name} - ${variant.name}" hiện đã ngừng kinh doanh.`);
      } else if (availableStock <= 0) {
        status = 'OUT_OF_STOCK';
        allLinesBuyable = false;
        warnings.push(`"${product.name} - ${variant.name}" đã hết hàng.`);
      } else if (line.quantity > availableStock) {
        status = 'INSUFFICIENT_STOCK';
        allLinesBuyable = false;
        warnings.push(
          `"${product.name} - ${variant.name}" chỉ còn ${availableStock} sản phẩm.`,
        );
      } else if (priceChanged) {
        status = 'PRICE_CHANGED';
        anyPriceChanged = true;
        warnings.push(`Giá "${product.name} - ${variant.name}" đã được cập nhật.`);
      }

      const lineTotal = unitPrice * line.quantity;
      if (isActive && availableStock > 0) {
        pricedLines.push({
          unitPrice,
          quantity: Math.min(line.quantity, availableStock),
        });
      }

      validatedItems.push({
        productId: product.id,
        variantId: variant.id,
        productName: product.name,
        variantName: variant.name,
        sku: variant.sku,
        thumbnailUrl: variant.imageUrl ?? product.thumbnailUrl,
        quantity: line.quantity,
        availableStock,
        unitPrice,
        lineTotal,
        isActive,
        status,
      });
    } else {
      if (line.variantId !== null) {
        throw new AppError(
          400,
          'INVALID_VARIANT',
          `Sản phẩm "${product.name}" không có phân loại biến thể.`,
        );
      }

      const isActive = product.isActive && product.category.isActive;
      const availableStock = product.stockQuantity ?? 0;
      const unitPrice = product.price;
      const priceChanged =
        line.expectedUnitPrice !== undefined && line.expectedUnitPrice !== unitPrice;

      let status: CartLineStatus = 'OK';
      if (!isActive) {
        status = 'INACTIVE';
        allLinesBuyable = false;
        warnings.push(`"${product.name}" hiện đã ngừng kinh doanh.`);
      } else if (availableStock <= 0) {
        status = 'OUT_OF_STOCK';
        allLinesBuyable = false;
        warnings.push(`"${product.name}" đã hết hàng.`);
      } else if (line.quantity > availableStock) {
        status = 'INSUFFICIENT_STOCK';
        allLinesBuyable = false;
        warnings.push(`"${product.name}" chỉ còn ${availableStock} sản phẩm.`);
      } else if (priceChanged) {
        status = 'PRICE_CHANGED';
        anyPriceChanged = true;
        warnings.push(`Giá "${product.name}" đã được cập nhật.`);
      }

      const lineTotal = unitPrice * line.quantity;
      if (isActive && availableStock > 0) {
        pricedLines.push({
          unitPrice,
          quantity: Math.min(line.quantity, availableStock),
        });
      }

      validatedItems.push({
        productId: product.id,
        variantId: null,
        productName: product.name,
        variantName: null,
        sku: product.sku,
        thumbnailUrl: product.thumbnailUrl,
        quantity: line.quantity,
        availableStock,
        unitPrice,
        lineTotal,
        isActive,
        status,
      });
    }
  }

  const rawSubtotal = pricedLines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);

  let appliedCoupon: {
    code: string;
    name: string;
    discountType: 'PERCENT' | 'FIXED' | 'SHIPPING';
    discountValue: number;
    maxDiscountAmount: number | null;
  } | null = null;
  let couponStatus: {
    code: string;
    name?: string;
    discountType?: 'PERCENT' | 'FIXED' | 'SHIPPING';
    valid: boolean;
    reason: string | null;
  } | null = null;

  if (body.couponCode && pricedLines.length > 0) {
    const normalizedCode = body.couponCode.trim().toUpperCase();
    const dbNow = await getDbNow(prisma);
    const coupon = await prisma.coupon.findUnique({ where: { code: normalizedCode } });

    let invalidReason: string | null = null;
    if (!coupon) {
      invalidReason = 'Mã giảm giá không tồn tại.';
    } else if (!coupon.isActive) {
      invalidReason = 'Mã giảm giá hiện đã ngừng áp dụng.';
    } else if (dbNow < coupon.startsAt || dbNow > coupon.expiresAt) {
      invalidReason = 'Mã giảm giá đã hết hạn hoặc chưa đến thời gian áp dụng.';
    } else if (coupon.usedCount >= coupon.usageLimit) {
      invalidReason = 'Mã giảm giá đã hết lượt sử dụng.';
    } else if ((coupon.memberOnly || coupon.firstOrderOnly) && !req.user) {
      invalidReason = 'Mã giảm giá này chỉ dành cho thành viên đã đăng nhập.';
    } else if (rawSubtotal < coupon.minOrderAmount) {
      invalidReason = `Đơn hàng tối thiểu ${coupon.minOrderAmount.toLocaleString('vi-VN')}đ để áp dụng mã này.`;
    } else if (coupon.discountType === 'SHIPPING' && computeShippingFee(rawSubtotal) === 0) {
      invalidReason = 'Đơn hàng đã đạt mức miễn phí vận chuyển nên không cần áp dụng mã miễn phí ship.';
    } else if (req.user) {
      const userRedemptions = await prisma.couponRedemption.count({
        where: {
          couponId: coupon.id,
          userId: req.user.id,
          status: { in: ['RESERVED', 'REDEEMED'] },
        },
      });
      if (userRedemptions >= coupon.perUserLimit) {
        invalidReason = 'Bạn đã sử dụng hết lượt cho mã giảm giá này.';
      } else if (coupon.firstOrderOnly) {
        const priorOrders = await prisma.order.count({
          where: { userId: req.user.id, orderStatus: { not: 'CANCELLED' } },
        });
        if (priorOrders > 0) {
          invalidReason = 'Mã giảm giá này chỉ áp dụng cho đơn hàng đầu tiên.';
        }
      }
    }

    if (invalidReason || !coupon) {
      couponStatus = {
        code: normalizedCode,
        valid: false,
        reason: invalidReason ?? 'Mã giảm giá không hợp lệ.',
      };
      warnings.push(couponStatus.reason ?? 'Mã giảm giá không hợp lệ.');
    } else {
      appliedCoupon = {
        code: coupon.code,
        name: coupon.name,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        maxDiscountAmount: coupon.maxDiscountAmount,
      };
      couponStatus = {
        code: coupon.code,
        name: coupon.name,
        discountType: coupon.discountType,
        valid: true,
        reason: null,
      };
    }
  }

  const pricing =
    pricedLines.length > 0
      ? computeOrderPricing(pricedLines, appliedCoupon)
      : {
          subtotal: 0,
          productDiscountAmount: 0,
          baseShippingFee: SITE_CONFIG.shippingFee,
          shippingDiscountAmount: 0,
          finalShippingFee: SITE_CONFIG.shippingFee,
          shippingFee: SITE_CONFIG.shippingFee,
          discountAmount: 0,
          freeShipThreshold: SITE_CONFIG.freeShipThreshold,
          totalAmount: SITE_CONFIG.shippingFee,
        };

  const shippingChanged =
    body.expectedShippingFee !== undefined &&
    body.expectedShippingFee !== pricing.shippingFee;
  if (shippingChanged) {
    warnings.push('Phí vận chuyển đã thay đổi theo giá trị đơn hàng hiện tại.');
  }

  const totalChanged =
    body.expectedTotalAmount !== undefined &&
    body.expectedTotalAmount !== pricing.totalAmount;

  const hasChanges =
    anyPriceChanged ||
    !allLinesBuyable ||
    shippingChanged ||
    totalChanged ||
    Boolean(couponStatus && !couponStatus.valid);

  res.status(200).json({
    valid: allLinesBuyable,
    hasChanges,
    items: validatedItems,
    pricing,
    coupon: couponStatus,
    warnings,
  });
});
