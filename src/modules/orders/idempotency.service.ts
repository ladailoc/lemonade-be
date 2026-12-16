import { sha256Hex } from '../../lib/crypto';
import type { MergedOrderLine } from './line-items';

export interface CanonicalOrderPayload {
  mode: 'cart' | 'buy-now';
  userId?: string | null;
  couponCode?: string | null;
  customerName: string;
  customerPhoneNormalized: string;
  customerEmail: string | null;
  province: string;
  addressDetail: string;
  note: string | null;
  paymentMethod: 'COD' | 'BANK_TRANSFER';
  items: MergedOrderLine[];
  agreedSubtotal: number | null;
  agreedTotal: number | null;
}

export function buildOrderRequestHash(payload: CanonicalOrderPayload): string {
  const sortedItems = [...payload.items]
    .sort((a, b) => {
      const prodCmp = a.productId.localeCompare(b.productId);
      if (prodCmp !== 0) return prodCmp;
      return (a.variantId ?? '').localeCompare(b.variantId ?? '');
    })
    .map((item) => ({
      productId: item.productId,
      variantId: item.variantId ?? null,
      quantity: item.quantity,
    }));

  const canonical = {
    mode: payload.mode,
    userId: payload.userId ?? null,
    couponCode: payload.couponCode ? payload.couponCode.trim().toUpperCase() : null,
    customerName: payload.customerName.trim(),
    customerPhoneNormalized: payload.customerPhoneNormalized,
    customerEmail: payload.customerEmail ? payload.customerEmail.trim().toLowerCase() : null,
    province: payload.province.trim(),
    addressDetail: payload.addressDetail.trim(),
    note: payload.note ? payload.note.trim() : null,
    paymentMethod: payload.paymentMethod,
    items: sortedItems,
    agreedSubtotal: payload.agreedSubtotal ?? null,
    agreedTotal: payload.agreedTotal ?? null,
  };

  return sha256Hex(JSON.stringify(canonical));
}
