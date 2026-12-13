import type { InventoryReservationStatus, Prisma } from '@prisma/client';
import { AppError } from '../../middleware/error-handler';
import type { MergedOrderLine } from './line-items';

interface LockedProductRow {
  id: string;
  name: string;
  slug: string;
  sku: string;
  thumbnail_url: string;
  price: number;
  has_variants: boolean;
  stock_quantity: number | null;
  is_active: boolean;
  category_is_active: boolean;
}

interface LockedVariantRow {
  id: string;
  product_id: string;
  name: string;
  sku: string;
  image_url: string | null;
  price_override: number | null;
  stock_quantity: number;
  is_active: boolean;
}

interface ReleasedReservationRow {
  id: string;
  product_id: string;
  variant_id: string | null;
  quantity: number;
}

export interface ResolvedOrderLine {
  productId: string;
  variantId: string | null;
  productNameSnapshot: string;
  variantNameSnapshot: string | null;
  skuSnapshot: string;
  thumbnailUrlSnapshot: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  availableStock: number;
}

/**
 * Acquires deterministic ascending-UUID FOR UPDATE locks on products & variants,
 * validates active status, variant ownership (BR-PROD-03), and stock availability.
 */
export async function lockAndValidateOrderLines(
  tx: Prisma.TransactionClient,
  mergedLines: MergedOrderLine[],
  insufficientStockCode: 'OUT_OF_STOCK' | 'INSUFFICIENT_STOCK_FOR_RETRY' = 'OUT_OF_STOCK',
): Promise<ResolvedOrderLine[]> {
  const productIds = Array.from(new Set(mergedLines.map((l) => l.productId))).sort((a, b) =>
    a.localeCompare(b),
  );
  const variantIds = Array.from(
    new Set(mergedLines.map((l) => l.variantId).filter((id): id is string => id !== null)),
  ).sort((a, b) => a.localeCompare(b));

  const lockedProducts = await tx.$queryRaw<LockedProductRow[]>`
    SELECT p.id, p.name, p.slug, p.sku, p.thumbnail_url, p.price, p.has_variants,
           p.stock_quantity, p.is_active, c.is_active AS category_is_active
    FROM products p
    JOIN categories c ON c.id = p.category_id
    WHERE p.id = ANY(${productIds}::uuid[])
    ORDER BY p.id ASC
    FOR UPDATE OF p
  `;

  const productMap = new Map<string, LockedProductRow>(lockedProducts.map((p) => [p.id, p]));

  let variantMap = new Map<string, LockedVariantRow>();
  if (variantIds.length > 0) {
    const lockedVariants = await tx.$queryRaw<LockedVariantRow[]>`
      SELECT id, product_id, name, sku, image_url, price_override, stock_quantity, is_active
      FROM product_variants
      WHERE id = ANY(${variantIds}::uuid[])
      ORDER BY id ASC
      FOR UPDATE
    `;
    variantMap = new Map<string, LockedVariantRow>(lockedVariants.map((v) => [v.id, v]));
  }

  const resolved: ResolvedOrderLine[] = [];

  for (const line of mergedLines) {
    const product = productMap.get(line.productId);
    if (!product || !product.is_active || !product.category_is_active) {
      if (insufficientStockCode === 'INSUFFICIENT_STOCK_FOR_RETRY') {
        throw new AppError(
          409,
          'INSUFFICIENT_STOCK_FOR_RETRY',
          'Sản phẩm trong đơn hàng hiện không còn khả dụng để thanh toán lại.',
        );
      }
      throw new AppError(
        409,
        'PRODUCT_INACTIVE',
        'Một hoặc nhiều sản phẩm trong đơn hàng hiện đã ngừng kinh doanh.',
      );
    }

    if (product.has_variants) {
      if (!line.variantId) {
        throw new AppError(
          400,
          'INVALID_VARIANT',
          `Sản phẩm "${product.name}" yêu cầu chọn phân loại hợp lệ.`,
        );
      }

      const variant = variantMap.get(line.variantId);
      if (!variant || variant.product_id !== product.id || !variant.is_active) {
        throw new AppError(
          400,
          'INVALID_VARIANT',
          `Phân loại sản phẩm không hợp lệ hoặc không thuộc "${product.name}".`,
        );
      }

      if (variant.stock_quantity < line.quantity) {
        throw new AppError(
          409,
          insufficientStockCode,
          `Sản phẩm "${product.name} - ${variant.name}" không đủ tồn kho (còn ${variant.stock_quantity}).`,
          {
            productId: product.id,
            variantId: variant.id,
            availableStock: variant.stock_quantity,
            requestedQuantity: line.quantity,
          },
        );
      }

      const unitPrice = variant.price_override ?? product.price;
      resolved.push({
        productId: product.id,
        variantId: variant.id,
        productNameSnapshot: product.name,
        variantNameSnapshot: variant.name,
        skuSnapshot: variant.sku,
        thumbnailUrlSnapshot: variant.image_url ?? product.thumbnail_url,
        unitPrice,
        quantity: line.quantity,
        lineTotal: unitPrice * line.quantity,
        availableStock: variant.stock_quantity,
      });
    } else {
      if (line.variantId !== null) {
        throw new AppError(
          400,
          'INVALID_VARIANT',
          `Sản phẩm "${product.name}" không hỗ trợ phân loại biến thể.`,
        );
      }

      const stock = product.stock_quantity ?? 0;
      if (stock < line.quantity) {
        throw new AppError(
          409,
          insufficientStockCode,
          `Sản phẩm "${product.name}" không đủ tồn kho (còn ${stock}).`,
          {
            productId: product.id,
            variantId: null,
            availableStock: stock,
            requestedQuantity: line.quantity,
          },
        );
      }

      const unitPrice = product.price;
      resolved.push({
        productId: product.id,
        variantId: null,
        productNameSnapshot: product.name,
        variantNameSnapshot: null,
        skuSnapshot: product.sku,
        thumbnailUrlSnapshot: product.thumbnail_url,
        unitPrice,
        quantity: line.quantity,
        lineTotal: unitPrice * line.quantity,
        availableStock: stock,
      });
    }
  }

  return resolved;
}

export async function deductStockForLines(
  tx: Prisma.TransactionClient,
  resolvedLines: Array<{ productId: string; variantId: string | null; quantity: number }>,
): Promise<void> {
  for (const line of resolvedLines) {
    if (line.variantId) {
      await tx.productVariant.update({
        where: { id: line.variantId },
        data: { stockQuantity: { decrement: line.quantity } },
      });
    } else {
      await tx.product.update({
        where: { id: line.productId },
        data: { stockQuantity: { decrement: line.quantity } },
      });
    }
  }
}

/**
 * Atomically transitions InventoryReservation rows matching `fromStatuses` -> `nextStatus`
 * and restores product/variant stock strictly once per released row (BR-INV-06).
 */
export async function releaseOrderReservationsOnce(
  tx: Prisma.TransactionClient,
  orderId: string,
  nextStatus: 'EXPIRED' | 'RELEASED',
  fromStatuses: InventoryReservationStatus[],
  now: Date,
): Promise<number> {
  const statusStrings = fromStatuses as string[];

  const releasedRows = await tx.$queryRaw<ReleasedReservationRow[]>`
    UPDATE inventory_reservations
    SET status = ${nextStatus}::"InventoryReservationStatus",
        released_at = ${now},
        updated_at = ${now}
    WHERE order_id = ${orderId}::uuid
      AND status = ANY(${statusStrings}::"InventoryReservationStatus"[])
    RETURNING id, product_id, variant_id, quantity
  `;

  for (const row of releasedRows) {
    if (row.variant_id) {
      await tx.productVariant.update({
        where: { id: row.variant_id },
        data: { stockQuantity: { increment: row.quantity } },
      });
    } else {
      await tx.product.update({
        where: { id: row.product_id },
        data: { stockQuantity: { increment: row.quantity } },
      });
    }
  }

  return releasedRows.length;
}

export async function commitOrderHeldReservations(
  tx: Prisma.TransactionClient,
  orderId: string,
  now: Date,
): Promise<number> {
  const result = await tx.inventoryReservation.updateMany({
    where: {
      orderId,
      status: 'HELD',
    },
    data: {
      status: 'COMMITTED',
      updatedAt: now,
    },
  });
  return result.count;
}
