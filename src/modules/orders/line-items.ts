import { SITE_CONFIG } from '../../config/site-config';
import { AppError } from '../../middleware/error-handler';

export interface RawOrderLineInput {
  productId: string;
  variantId?: string | null;
  quantity: number;
  expectedUnitPrice?: number;
}

export interface MergedOrderLine {
  productId: string;
  variantId: string | null;
  quantity: number;
  expectedUnitPrice?: number;
}

/**
 * Merges duplicate (productId, variantId) lines prior to locking & stock validation
 * so clients cannot bypass per-line quantity or stock caps via split lines (BR-ORDER-03, TC37).
 */
export function mergeOrderLineItems(items: RawOrderLineInput[]): MergedOrderLine[] {
  const map = new Map<string, MergedOrderLine>();

  for (const item of items) {
    const normalizedVariantId = item.variantId ?? null;
    const key = `${item.productId}::${normalizedVariantId ?? 'SIMPLE'}`;
    const existing = map.get(key);
    if (existing) {
      existing.quantity += item.quantity;
    } else {
      map.set(key, {
        productId: item.productId,
        variantId: normalizedVariantId,
        quantity: item.quantity,
        expectedUnitPrice: item.expectedUnitPrice,
      });
    }
  }

  const merged = Array.from(map.values());
  if (merged.length > SITE_CONFIG.limits.maxOrderItems) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Mỗi đơn hàng chỉ hỗ trợ tối đa ${SITE_CONFIG.limits.maxOrderItems} dòng sản phẩm.`,
    );
  }

  for (const line of merged) {
    if (line.quantity > SITE_CONFIG.limits.maxLineQuantity) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `Số lượng mỗi sản phẩm sau gộp dòng không được vượt quá ${SITE_CONFIG.limits.maxLineQuantity}.`,
      );
    }
  }

  return merged;
}
