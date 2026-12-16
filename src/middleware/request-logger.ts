import type { NextFunction, Request, Response } from 'express';

const REDACTED = '[REDACTED]';

const SENSITIVE_HEADER_KEYS = new Set([
  'x-order-token',
  'x-chat-token',
  'x-simulator-key',
  'x-cron-secret',
  'authorization',
  'cookie',
]);

const SENSITIVE_BODY_KEYS = new Set([
  'customername',
  'fullname',
  'recipientname',
  'customerphone',
  'recipientphone',
  'phone',
  'customeremail',
  'email',
  'addressdetail',
  'orderaccesstoken',
  'accesstokenhash',
  'guestchattoken',
  'guesttokenhash',
  'contactinfo',
  'password',
  'currentpassword',
  'newpassword',
  'confirmpassword',
  'confirmnewpassword',
  'x-chat-token',
  'x-order-token',
  'authorization',
  'x-simulator-key',
]);

export function redactHeaders(
  headers: Record<string, string | string[] | undefined>,
): Record<string, string | string[] | undefined> {
  const result: Record<string, string | string[] | undefined> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (SENSITIVE_HEADER_KEYS.has(key.toLowerCase())) {
      result[key] = REDACTED;
    } else {
      result[key] = value;
    }
  }
  return result;
}

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_BODY_KEYS.has(key.toLowerCase())) {
        out[key] = REDACTED;
      } else {
        out[key] = redactSensitiveData(val, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  if (process.env.NODE_ENV === 'test') {
    next();
    return;
  }

  const startedAt = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - startedAt;
    const logPayload = {
      timestamp: new Date().toISOString(),
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      durationMs,
      headers: redactHeaders({
        'user-agent': req.header('user-agent'),
        'x-order-token': req.header('x-order-token'),
        'x-chat-token': req.header('x-chat-token'),
        'x-simulator-key': req.header('x-simulator-key'),
        'x-cron-secret': req.header('x-cron-secret'),
        authorization: req.header('authorization'),
      }),
      body: req.method !== 'GET' ? redactSensitiveData(req.body) : undefined,
    };
    console.log(JSON.stringify(logPayload));
  });

  next();
}
