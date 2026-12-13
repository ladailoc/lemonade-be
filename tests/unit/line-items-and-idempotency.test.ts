import { describe, expect, it } from 'vitest';
import { buildOrderRequestHash } from '../../src/modules/orders/idempotency.service';
import { mergeOrderLineItems } from '../../src/modules/orders/line-items';

describe('Duplicate line merging (TC37) & canonical Idempotency requestHash', () => {
  const prodA = '11111111-1111-4111-8111-111111111111';
  const prodB = '22222222-2222-4222-8222-222222222222';
  const var1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const var2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  it('merges identical (productId, variantId) lines and preserves distinct variants', () => {
    const merged = mergeOrderLineItems([
      { productId: prodA, variantId: var1, quantity: 2 },
      { productId: prodA, variantId: var1, quantity: 3 },
      { productId: prodA, variantId: var2, quantity: 1 },
      { productId: prodB, variantId: null, quantity: 2 },
    ]);

    expect(merged).toHaveLength(3);
    expect(merged.find((m) => m.variantId === var1)?.quantity).toBe(5);
    expect(merged.find((m) => m.variantId === var2)?.quantity).toBe(1);
    expect(merged.find((m) => m.productId === prodB)?.quantity).toBe(2);
  });

  it('rejects merged quantity exceeding max line limit (20)', () => {
    expect(() =>
      mergeOrderLineItems([
        { productId: prodA, variantId: var1, quantity: 12 },
        { productId: prodA, variantId: var1, quantity: 9 },
      ]),
    ).toThrow();
  });

  it('produces identical SHA-256 requestHash regardless of item order or whitespace', () => {
    const hash1 = buildOrderRequestHash({
      mode: 'cart',
      customerName: '  Nguyễn Minh Thư ',
      customerPhoneNormalized: '0912345678',
      customerEmail: 'Thu@Example.COM',
      province: 'TP. Hồ Chí Minh',
      addressDetail: '123 Lê Lợi, Quận 1',
      note: '  Giao giờ hành chính ',
      paymentMethod: 'BANK_TRANSFER',
      items: [
        { productId: prodB, variantId: null, quantity: 1 },
        { productId: prodA, variantId: var1, quantity: 2 },
      ],
      agreedSubtotal: 847000,
      agreedTotal: 847000,
    });

    const hash2 = buildOrderRequestHash({
      mode: 'cart',
      customerName: 'Nguyễn Minh Thư',
      customerPhoneNormalized: '0912345678',
      customerEmail: 'thu@example.com',
      province: 'TP. Hồ Chí Minh',
      addressDetail: '123 Lê Lợi, Quận 1',
      note: 'Giao giờ hành chính',
      paymentMethod: 'BANK_TRANSFER',
      items: [
        { productId: prodA, variantId: var1, quantity: 2 },
        { productId: prodB, variantId: null, quantity: 1 },
      ],
      agreedSubtotal: 847000,
      agreedTotal: 847000,
    });

    const hashDifferentQty = buildOrderRequestHash({
      mode: 'cart',
      customerName: 'Nguyễn Minh Thư',
      customerPhoneNormalized: '0912345678',
      customerEmail: 'thu@example.com',
      province: 'TP. Hồ Chí Minh',
      addressDetail: '123 Lê Lợi, Quận 1',
      note: 'Giao giờ hành chính',
      paymentMethod: 'BANK_TRANSFER',
      items: [
        { productId: prodA, variantId: var1, quantity: 3 },
        { productId: prodB, variantId: null, quantity: 1 },
      ],
      agreedSubtotal: 847000,
      agreedTotal: 847000,
    });

    expect(hash1).toHaveLength(64);
    expect(hash1).toBe(hash2);
    expect(hash1).not.toBe(hashDifferentQty);
  });
});
