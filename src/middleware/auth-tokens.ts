import type { NextFunction, Request, Response } from 'express';
import { getEnv } from '../config/env';
import { sha256Hex, timingSafeEqualSecret } from '../lib/crypto';
import { AppError } from './error-handler';
import { tryAttachAuthUser } from './jwt-auth';

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function rejectTokenInQuery(req: Request, _res: Response, next: NextFunction): void {
  if (req.query.token !== undefined) {
    throw new AppError(
      401,
      'TOKEN_IN_QUERY_FORBIDDEN',
      'Không được phép truyền token qua URL. Vui lòng sử dụng header X-Order-Token.',
    );
  }
  next();
}

export function requireOrderToken(req: Request, res: Response, next: NextFunction): void {
  rejectTokenInQuery(req, res, () => {
    const token = req.header('X-Order-Token')?.trim();
    if (!token) {
      throw new AppError(
        401,
        'MISSING_ORDER_TOKEN',
        'Thiếu mã xác thực đơn hàng (X-Order-Token).',
      );
    }
    res.locals.orderTokenHash = sha256Hex(token);
    next();
  });
}

export async function requireOrderAccess(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (req.query.token !== undefined) {
    throw new AppError(
      401,
      'TOKEN_IN_QUERY_FORBIDDEN',
      'Không được phép truyền token qua URL. Vui lòng sử dụng header X-Order-Token.',
    );
  }

  await tryAttachAuthUser(req);

  const token = req.header('X-Order-Token')?.trim();
  if (token) {
    res.locals.orderTokenHash = sha256Hex(token);
  }

  if (!req.user && !res.locals.orderTokenHash) {
    throw new AppError(
      401,
      'MISSING_ORDER_TOKEN',
      'Thiếu mã xác thực đơn hàng (X-Order-Token).',
    );
  }

  next();
}

export function requireIdempotencyKey(req: Request, res: Response, next: NextFunction): void {
  const key = req.header('Idempotency-Key')?.trim();
  if (!key) {
    throw new AppError(
      400,
      'MISSING_IDEMPOTENCY_KEY',
      'Thiếu header Idempotency-Key để đảm bảo an toàn tạo đơn hàng.',
    );
  }
  if (!UUID_V4_REGEX.test(key)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Idempotency-Key phải đúng định dạng UUID v4.',
    );
  }
  res.locals.idempotencyKey = key;
  next();
}

export function requireSimulatorAuth(req: Request, _res: Response, next: NextFunction): void {
  const env = getEnv();
  if (env.PAYMENT_MODE !== 'SANDBOX' || !env.ENABLE_PAYMENT_SIMULATOR) {
    throw new AppError(
      403,
      'SANDBOX_DISABLED',
      'Trình mô phỏng thanh toán Sandbox hiện đang tắt.',
    );
  }

  const providedKey = req.header('X-Simulator-Key')?.trim();
  if (!providedKey) {
    throw new AppError(
      401,
      'MISSING_SIMULATOR_KEY',
      'Thiếu khóa xác thực trình mô phỏng thanh toán (X-Simulator-Key).',
    );
  }

  if (!timingSafeEqualSecret(providedKey, env.SIMULATOR_API_KEY)) {
    throw new AppError(
      403,
      'INVALID_SIMULATOR_KEY',
      'Khóa xác thực trình mô phỏng thanh toán không hợp lệ.',
    );
  }

  next();
}

export function requireCronSecret(req: Request, _res: Response, next: NextFunction): void {
  const env = getEnv();
  const providedSecret = req.header('X-Cron-Secret')?.trim();
  if (!providedSecret) {
    throw new AppError(401, 'MISSING_CRON_SECRET', 'Thiếu khóa xác thực X-Cron-Secret.');
  }

  if (!timingSafeEqualSecret(providedSecret, env.CRON_SECRET)) {
    throw new AppError(403, 'INVALID_CRON_SECRET', 'Khóa X-Cron-Secret không hợp lệ.');
  }

  next();
}

export function setNoStoreHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader(
    'Cache-Control',
    'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
  );
  res.setHeader('Pragma', 'no-cache');
  next();
}
