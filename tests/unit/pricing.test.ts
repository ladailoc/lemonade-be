import { describe, expect, it } from 'vitest';
import { computeOrderPricing, computeShippingFee } from '../../src/modules/orders/pricing';

describe('Server-authoritative VND pricing & shipping rules', () => {
  it('charges 30,000 VND shipping when subtotal is below 500,000 VND', () => {
    expect(computeShippingFee(299000)).toBe(30000);
    expect(computeShippingFee(499999)).toBe(30000);

    const pricing = computeOrderPricing([{ unitPrice: 299000, quantity: 1 }]);
    expect(pricing).toEqual({
      subtotal: 299000,
      discountAmount: 0,
      shippingFee: 30000,
      freeShipThreshold: 500000,
      totalAmount: 329000,
    });
  });

  it('grants free shipping (0 VND) when subtotal is >= 500,000 VND', () => {
    expect(computeShippingFee(500000)).toBe(0);
    expect(computeShippingFee(598000)).toBe(0);

    const pricing = computeOrderPricing([
      { unitPrice: 250000, quantity: 2 },
    ]);
    expect(pricing).toEqual({
      subtotal: 500000,
      discountAmount: 0,
      shippingFee: 0,
      freeShipThreshold: 500000,
      totalAmount: 500000,
    });
  });

  it('rejects non-positive or floating-point monetary amounts', () => {
    expect(() => computeOrderPricing([{ unitPrice: 0, quantity: 1 }])).toThrow();
    expect(() => computeOrderPricing([{ unitPrice: 299.5, quantity: 1 }])).toThrow();
    expect(() => computeOrderPricing([{ unitPrice: 299000, quantity: 0 }])).toThrow();
  });
});
