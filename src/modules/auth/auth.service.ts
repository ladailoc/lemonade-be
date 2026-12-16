import { Prisma } from '@prisma/client';
import type { PrismaClient, UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { AppError } from '../../middleware/error-handler';
import { signAccessToken } from '../../middleware/jwt-auth';
import { tryNormalizeVietnamesePhone } from '../orders/phone';

const BCRYPT_ROUNDS = 10;

export interface SafeAuthUser {
  id: string;
  email: string;
  fullName: string;
  phoneNormalized: string | null;
  role: UserRole;
  tokenVersion: number;
  createdAt: string;
}

function toSafeAuthUser(user: {
  id: string;
  email: string;
  fullName: string;
  phoneNormalized: string | null;
  role: UserRole;
  tokenVersion: number;
  createdAt: Date;
}): SafeAuthUser {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phoneNormalized: user.phoneNormalized,
    role: user.role,
    tokenVersion: user.tokenVersion,
    createdAt: user.createdAt.toISOString(),
  };
}

export async function registerCustomer(
  prisma: PrismaClient,
  input: {
    email: string;
    password: string;
    fullName: string;
    phone?: string | null;
  },
): Promise<{ user: SafeAuthUser; accessToken: string }> {
  const emailNormalized = input.email.trim().toLowerCase();

  let phoneNormalized: string | null = null;
  if (input.phone && input.phone.trim() !== '') {
    const parsedPhone = tryNormalizeVietnamesePhone(input.phone);
    if (!parsedPhone) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Số điện thoại không đúng định dạng Việt Nam (ví dụ: 0912345678).',
      );
    }
    phoneNormalized = parsedPhone;
  }

  const existing = await prisma.user.findUnique({
    where: { email: emailNormalized },
    select: { id: true },
  });
  if (existing) {
    throw new AppError(409, 'EMAIL_EXISTS', 'Email này đã được đăng ký tài khoản.');
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);

  try {
    const created = await prisma.user.create({
      data: {
        email: emailNormalized,
        passwordHash,
        fullName: input.fullName.trim(),
        phoneNormalized,
        role: 'CUSTOMER',
        tokenVersion: 1,
        isActive: true,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        phoneNormalized: true,
        role: true,
        tokenVersion: true,
        createdAt: true,
      },
    });

    const accessToken = signAccessToken({
      id: created.id,
      role: created.role,
      tokenVersion: created.tokenVersion,
    });

    return {
      user: toSafeAuthUser(created),
      accessToken,
    };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError(409, 'EMAIL_EXISTS', 'Email này đã được đăng ký tài khoản.');
    }
    throw err;
  }
}

export async function loginUser(
  prisma: PrismaClient,
  input: {
    email: string;
    password: string;
  },
): Promise<{ user: SafeAuthUser; accessToken: string }> {
  const emailNormalized = input.email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email: emailNormalized },
    select: {
      id: true,
      email: true,
      passwordHash: true,
      fullName: true,
      phoneNormalized: true,
      role: true,
      tokenVersion: true,
      isActive: true,
      createdAt: true,
    },
  });

  if (!user) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không chính xác.');
  }

  const passwordMatches = await bcrypt.compare(input.password, user.passwordHash);
  if (!passwordMatches) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không chính xác.');
  }

  if (!user.isActive) {
    throw new AppError(403, 'ACCOUNT_DISABLED', 'Tài khoản này đã bị khóa hoặc vô hiệu hóa.');
  }

  const accessToken = signAccessToken({
    id: user.id,
    role: user.role,
    tokenVersion: user.tokenVersion,
  });

  return {
    user: toSafeAuthUser(user),
    accessToken,
  };
}

export async function logoutUser(
  prisma: PrismaClient,
  params: {
    userId: string;
    allDevices?: boolean;
  },
): Promise<{ success: true }> {
  if (params.allDevices) {
    await prisma.user.update({
      where: { id: params.userId },
      data: {
        tokenVersion: { increment: 1 },
      },
    });
  }

  return { success: true };
}

export async function changeUserPassword(
  prisma: PrismaClient,
  params: {
    userId: string;
    currentPassword: string;
    newPassword: string;
  },
): Promise<{ message: string }> {
  const user = await prisma.user.findUnique({
    where: { id: params.userId },
    select: { id: true, passwordHash: true, isActive: true },
  });

  if (!user || !user.isActive) {
    throw new AppError(401, 'UNAUTHORIZED', 'Phiên đăng nhập không hợp lệ.');
  }

  const matches = await bcrypt.compare(params.currentPassword, user.passwordHash);
  if (!matches) {
    throw new AppError(
      401,
      'INVALID_CURRENT_PASSWORD',
      'Mật khẩu hiện tại không chính xác.',
    );
  }

  const newHash = await bcrypt.hash(params.newPassword, BCRYPT_ROUNDS);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash: newHash,
        tokenVersion: { increment: 1 },
      },
    });
  });

  return {
    message: 'Đổi mật khẩu thành công. Các phiên đăng nhập cũ đã được thu hồi.',
  };
}
