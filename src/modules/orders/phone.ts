const VN_PHONE_REGEX = /^0(3|5|7|8|9)[0-9]{8}$/;

export function tryNormalizeVietnamesePhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s.-]/g, '');
  let normalized = cleaned;
  if (normalized.startsWith('+84')) {
    normalized = `0${normalized.slice(3)}`;
  } else if (normalized.startsWith('84') && normalized.length >= 11) {
    normalized = `0${normalized.slice(2)}`;
  }
  return VN_PHONE_REGEX.test(normalized) ? normalized : null;
}

export function normalizeVietnamesePhone(raw: string): string {
  const result = tryNormalizeVietnamesePhone(raw);
  if (!result) {
    throw new Error('Số điện thoại Việt Nam không hợp lệ.');
  }
  return result;
}

export function maskCustomerName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '***';
  if (parts.length === 1) {
    const word = parts[0]!;
    return `${word.slice(0, Math.min(2, word.length))}***`;
  }
  const first = parts[0]!;
  const last = parts[parts.length - 1]!;
  return `${first.slice(0, Math.min(2, first.length))}*** ${last}`;
}

export function maskPhone(normalizedPhone: string): string {
  if (normalizedPhone.length < 7) return '***';
  return `${normalizedPhone.slice(0, 3)}****${normalizedPhone.slice(-3)}`;
}

export function maskAddress(province: string): string {
  return `*** ${province.trim()}`;
}
