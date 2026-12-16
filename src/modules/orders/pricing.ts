import { SITE_CONFIG } from '../../config/site-config';

export interface PricedLine {
  unitPrice: number;
  quantity: number;
}

export interface PricingCouponInput {
  discountType: 'PERCENT' | 'FIXED' | 'SHIPPING';
  discountValue: number;
  maxDiscountAmount?: number | null;
}

export interface OrderPricingSummary {
  subtotal: number;
  productDiscountAmount: number;
  baseShippingFee: number;
  shippingDiscountAmount: number;
  finalShippingFee: number;
  shippingFee: number;
  discountAmount: number;
  freeShipThreshold: number;
  totalAmount: number;
}

export function computeShippingFee(subtotal: number): number {
  if (!Number.isInteger(subtotal) || subtotal <= 0) {
    return SITE_CONFIG.shippingFee;
  }
  return subtotal >= SITE_CONFIG.freeShipThreshold ? 0 : SITE_CONFIG.shippingFee;
}

export function computeOrderPricing(
  lines: PricedLine[],
  coupon?: PricingCouponInput | null,
): OrderPricingSummary {
  let subtotal = 0;
  for (const line of lines) {
    if (!Number.isInteger(line.unitPrice) || line.unitPrice <= 0) {
      throw new Error(`Invalid unitPrice: ${line.unitPrice}`);
    }
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      throw new Error(`Invalid quantity: ${line.quantity}`);
    }
    subtotal += line.unitPrice * line.quantity;
  }

  const baseShippingFee = computeShippingFee(subtotal);

  let productDiscountAmount = 0;
  let shippingDiscountAmount = 0;

  if (coupon) {
    if (!Number.isInteger(coupon.discountValue) || coupon.discountValue <= 0) {
      throw new Error(`Invalid coupon discountValue: ${coupon.discountValue}`);
    }
    if (coupon.discountType === 'PERCENT') {
      let rawDiscount = Math.floor((subtotal * coupon.discountValue) / 100);
      if (coupon.maxDiscountAmount !== null && coupon.maxDiscountAmount !== undefined) {
        rawDiscount = Math.min(rawDiscount, coupon.maxDiscountAmount);
      }
      productDiscountAmount = Math.min(subtotal, Math.max(0, rawDiscount));
    } else if (coupon.discountType === 'FIXED') {
      productDiscountAmount = Math.min(subtotal, Math.max(0, coupon.discountValue));
    } else if (coupon.discountType === 'SHIPPING') {
      shippingDiscountAmount = Math.min(baseShippingFee, Math.max(0, coupon.discountValue));
    }
  }

  const finalShippingFee = baseShippingFee - shippingDiscountAmount;
  const discountAmount = productDiscountAmount + shippingDiscountAmount;
  const totalAmount = subtotal - productDiscountAmount + finalShippingFee;

  return {
    subtotal,
    productDiscountAmount,
    baseShippingFee,
    shippingDiscountAmount,
    finalShippingFee,
    shippingFee: finalShippingFee,
    discountAmount,
    freeShipThreshold: SITE_CONFIG.freeShipThreshold,
    totalAmount,
  };
}
