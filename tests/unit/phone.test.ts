import { describe, expect, it } from 'vitest';
import {
  maskAddress,
  maskCustomerName,
  maskPhone,
  normalizeVietnamesePhone,
  tryNormalizeVietnamesePhone,
} from '../../src/modules/orders/phone';

describe('Vietnamese phone normalization (BR-ORDER-18) & PII masking', () => {
  it('normalizes spaces, hyphens, dots, +84, and 84 prefixes', () => {
    expect(normalizeVietnamesePhone('+84 912-345.678')).toBe('0912345678');
    expect(normalizeVietnamesePhone('84 355 608 016')).toBe('0355608016');
    expect(normalizeVietnamesePhone('0355.608.016')).toBe('0355608016');
    expect(normalizeVietnamesePhone('0789123456')).toBe('0789123456');
    expect(normalizeVietnamesePhone('0812345678')).toBe('0812345678');
    expect(normalizeVietnamesePhone('0567890123')).toBe('0567890123');
    expect(normalizeVietnamesePhone('0212345678')).toBe('0212345678');
    expect(normalizeVietnamesePhone('02838123456')).toBe('02838123456');
  });

  it('rejects invalid Vietnamese phone numbers', () => {
    expect(tryNormalizeVietnamesePhone('0012345678')).toBeNull();
    expect(tryNormalizeVietnamesePhone('091234567')).toBeNull();
    expect(tryNormalizeVietnamesePhone('091234567890')).toBeNull();
    expect(tryNormalizeVietnamesePhone('09123abc78')).toBeNull();
    expect(() => normalizeVietnamesePhone('invalid')).toThrow();
  });

  it('masks customer name, phone, and address safely for /track-order', () => {
    expect(maskCustomerName('Nguyễn Minh Thư')).toBe('Ng*** Thư');
    expect(maskCustomerName('Bảo')).toBe('Bả***');
    expect(maskPhone('0912345678')).toBe('091****678');
    expect(maskAddress('TP. Hồ Chí Minh')).toBe('*** TP. Hồ Chí Minh');
  });
});
