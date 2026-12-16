import { describe, expect, it } from 'vitest';
import { computeOrderPricing, computeShippingFee } from '../../src/modules/orders/pricing';

describe('Server-authoritative VND pricing & shipping rules', () => {
  it('charges 30,000 VND shipping when subtotal is below 500,000 VND', () => {
    expect(computeShippingFee(299000)).toBe(30000);
    expect(computeShippingFee(499999)).toBe(30000);

    const pricing = computeOrderPricing([{ unitPrice: 299000, quantity: 1 }]);
    expect(pricing).toEqual({
      subtotal: 299000,
      productDiscountAmount: 0,
      baseShippingFee: 30000,
      shippingDiscountAmount: 0,
      finalShippingFee: 30000,
      shippingFee: 30000,
      discountAmount: 0,
      freeShipThreshold: 500000,
      totalAmount: 329000,
    });
  });

  it('grants free shipping (0 VND) when subtotal is >= 500,000 VND', () => {
    expect(computeShippingFee(500000)).toBe(0);
    expect(computeShippingFee(598000)).toBe(0);

    const pricing = computeOrderPricing([{ unitPrice: 250000, quantity: 2 }]);
    expect(pricing).toEqual({
      subtotal: 500000,
      productDiscountAmount: 0,
      baseShippingFee: 0,
      shippingDiscountAmount: 0,
      finalShippingFee: 0,
      shippingFee: 0,
      discountAmount: 0,
      freeShipThreshold: 500000,
      totalAmount: 500000,
    });
  });

  it('computes PERCENT coupon with Math.floor and maxDiscountAmount cap', () => {
    const pricing = computeOrderPricing([{ unitPrice: 299000, quantity: 1 }], {
      discountType: 'PERCENT',
      discountValue: 15,
      maxDiscountAmount: 40000,
    });
    expect(pricing).toEqual({
      subtotal: 299000,
      productDiscountAmount: 40000,
      baseShippingFee: 30000,
      shippingDiscountAmount: 0,
      finalShippingFee: 30000,
      shippingFee: 30000,
      discountAmount: 40000,
      freeShipThreshold: 500000,
      totalAmount: 289000,
    });
  });

  it('TC83: SHIPPING coupon never double-subtracts shippingDiscountAmount and clamps finalShippingFee >= 0', () => {
    const pricing = computeOrderPricing([{ unitPrice: 299000, quantity: 1 }], {
      discountType: 'SHIPPING',
      discountValue: 50000,
    });
    expect(pricing).toEqual({
      subtotal: 299000,
      productDiscountAmount: 0,
      baseShippingFee: 30000,
      shippingDiscountAmount: 30000,
      finalShippingFee: 0,
      shippingFee: 0,
      discountAmount: 30000,
      freeShipThreshold: 500000,
      totalAmount: 299000,
    });
  });

  it('TC82: supports totalAmount === 0 when product discount covers 100% of freeship subtotal', () => {
    const pricing = computeOrderPricing([{ unitPrice: 500000, quantity: 1 }], {
      discountType: 'PERCENT',
      discountValue: 100,
      maxDiscountAmount: null,
    });
    expect(pricing).toEqual({
      subtotal: 500000,
      productDiscountAmount: 500000,
      baseShippingFee: 0,
      shippingDiscountAmount: 0,
      finalShippingFee: 0,
      shippingFee: 0,
      discountAmount: 500000,
      freeShipThreshold: 500000,
      totalAmount: 0,
    });
  });

  it('rejects non-positive or floating-point monetary amounts', () => {
    expect(() => computeOrderPricing([{ unitPrice: 0, quantity: 1 }])).toThrow();
    expect(() => computeOrderPricing([{ unitPrice: 299.5, quantity: 1 }])).toThrow();
    expect(() => computeOrderPricing([{ unitPrice: 299000, quantity: 0 }])).toThrow();
  });
});
