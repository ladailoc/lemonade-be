import type { UserRole } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { getEnv } from '../config/env';
import { prisma } from '../config/prisma';
import { AppError } from './error-handler';

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  phoneNormalized: string | null;
  role: UserRole;
  tokenVersion: number;
}

export interface JwtAccessClaims {
  sub: string;
  role: UserRole;
  tv: number;
  iat?: number;
  exp?: number;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export function signAccessToken(user: {
  id: string;
  role: UserRole;
  tokenVersion: number;
}): string {
  const env = getEnv();
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      tv: user.tokenVersion,
    },
    env.JWT_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: '7d',
    },
  );
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.header('Authorization');
  if (!authHeader || authHeader.trim() === '') {
    return null;
  }
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match || !match[1]) {
    throw new AppError(401, 'INVALID_TOKEN', 'Header Authorization phải theo định dạng Bearer <token>.');
  }
  return match[1].trim();
}

export async function verifyAndLoadUser(token: string): Promise<AuthenticatedUser> {
  const env = getEnv();
  let decoded: JwtAccessClaims;

  try {
    const raw = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
    if (
      !raw ||
      typeof raw !== 'object' ||
      typeof (raw as JwtAccessClaims).sub !== 'string' ||
      typeof (raw as JwtAccessClaims).tv !== 'number'
    ) {
      throw new AppError(401, 'INVALID_TOKEN', 'Token xác thực không hợp lệ.');
    }
    decoded = raw as JwtAccessClaims;
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    if (err instanceof jwt.TokenExpiredError) {
      throw new AppError(
        401,
        'TOKEN_EXPIRED',
        'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
      );
    }
    throw new AppError(401, 'INVALID_TOKEN', 'Token xác thực không hợp lệ.');
  }

  const user = await prisma.user.findUnique({
    where: { id: decoded.sub },
    select: {
      id: true,
      email: true,
      fullName: true,
      phoneNormalized: true,
      role: true,
      tokenVersion: true,
      isActive: true,
    },
  });

  if (!user) {
    throw new AppError(401, 'INVALID_TOKEN', 'Tài khoản không tồn tại.');
  }

  if (!user.isActive) {
    throw new AppError(401, 'ACCOUNT_DISABLED', 'Tài khoản đã bị vô hiệu hóa.');
  }

  if (decoded.tv !== user.tokenVersion) {
    throw new AppError(
      401,
      'TOKEN_REVOKED',
      'Phiên đăng nhập đã bị thu hồi. Vui lòng đăng nhập lại.',
    );
  }

  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phoneNormalized: user.phoneNormalized,
    role: user.role,
    tokenVersion: user.tokenVersion,
  };
}

export async function tryAttachAuthUser(req: Request): Promise<AuthenticatedUser | undefined> {
  const token = extractBearerToken(req);
  if (!token) {
    return undefined;
  }
  const user = await verifyAndLoadUser(token);
  req.user = user;
  return user;
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    throw new AppError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để tiếp tục.');
  }
  req.user = await verifyAndLoadUser(token);
  next();
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  await tryAttachAuthUser(req);
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để tiếp tục.');
  }
  if (req.user.role !== 'ADMIN') {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Bạn không có quyền quản trị để thực hiện thao tác này.',
    );
  }
  next();
}
