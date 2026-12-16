import crypto from 'node:crypto';

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * Constant-time string comparison using fixed-length SHA-256 digests so neither
 * secret value nor secret length is leaked via timing side-channels.
 */
export function timingSafeEqualSecret(provided: string, expected: string): boolean {
  const providedDigest = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

export function generateOrderAccessToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256Hex(rawToken);
  return { rawToken, tokenHash };
}

function randomCodeSuffix(length = 6): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    const byte = bytes[i] ?? 0;
    out += alphabet[byte % alphabet.length];
  }
  return out;
}

function formatDateYmd(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

export function generateOrderCode(now: Date = new Date()): string {
  return `LMN-${formatDateYmd(now)}-${randomCodeSuffix(6)}`;
}

export function generatePaymentCode(now: Date = new Date()): string {
  return `PAY-${formatDateYmd(now)}-${randomCodeSuffix(6)}`;
}

export function generateConversationCode(now: Date = new Date()): string {
  return `CHAT-${formatDateYmd(now)}-${randomCodeSuffix(6)}`;
}
