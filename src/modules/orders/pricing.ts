import { SITE_CONFIG } from '../../config/site-config';

export interface PricedLine {
  unitPrice: number;
  quantity: number;
}

export interface OrderPricingSummary {
  subtotal: number;
  discountAmount: number;
  shippingFee: number;
  freeShipThreshold: number;
  totalAmount: number;
}

export function computeShippingFee(subtotal: number): number {
  if (!Number.isInteger(subtotal) || subtotal <= 0) {
    return SITE_CONFIG.shippingFee;
  }
  return subtotal >= SITE_CONFIG.freeShipThreshold ? 0 : SITE_CONFIG.shippingFee;
}

export function computeOrderPricing(lines: PricedLine[]): OrderPricingSummary {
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

  const discountAmount = 0;
  const shippingFee = computeShippingFee(subtotal);
  const totalAmount = subtotal - discountAmount + shippingFee;

  return {
    subtotal,
    discountAmount,
    shippingFee,
    freeShipThreshold: SITE_CONFIG.freeShipThreshold,
    totalAmount,
  };
}
