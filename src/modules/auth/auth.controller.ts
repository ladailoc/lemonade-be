import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { setNoStoreHeaders } from '../../middleware/auth-tokens';
import { AppError } from '../../middleware/error-handler';
import { requireAuth } from '../../middleware/jwt-auth';
import { authLimiter } from '../../middleware/rate-limit';
import { validateBody } from '../../middleware/validate';
import {
  changeUserPassword,
  loginUser,
  logoutUser,
  registerCustomer,
} from './auth.service';

export const authRouter = Router();

const RegisterBodySchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Email không hợp lệ.').max(160),
    password: z.string().min(8, 'Mật khẩu phải có ít nhất 8 ký tự.').max(128),
    confirmPassword: z.string().min(8, 'Xác nhận mật khẩu phải có ít nhất 8 ký tự.').max(128),
    fullName: z.string().trim().min(2, 'Họ tên phải từ 2 ký tự.').max(100),
    phone: z
      .union([z.string().trim().max(25), z.literal('')])
      .optional()
      .nullable(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.password !== data.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['confirmPassword'],
        message: 'Mật khẩu xác nhận không khớp.',
      });
    }
  });

const LoginBodySchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Email không hợp lệ.').max(160),
    password: z.string().min(1, 'Vui lòng nhập mật khẩu.').max(128),
  })
  .strict();

const LogoutBodySchema = z
  .object({
    allDevices: z.boolean().optional(),
  })
  .strict()
  .optional();

const ChangePasswordBodySchema = z
  .object({
    currentPassword: z.string().min(1, 'Vui lòng nhập mật khẩu hiện tại.').max(128),
    newPassword: z.string().min(8, 'Mật khẩu mới phải có ít nhất 8 ký tự.').max(128),
    confirmNewPassword: z
      .string()
      .min(8, 'Xác nhận mật khẩu mới phải có ít nhất 8 ký tự.')
      .max(128),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.newPassword !== data.confirmNewPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['confirmNewPassword'],
        message: 'Mật khẩu mới xác nhận không khớp.',
      });
    }
  });

authRouter.use(setNoStoreHeaders);

authRouter.post(
  '/register',
  authLimiter,
  (req, _res, next) => {
    if (req.body && typeof req.body === 'object' && 'role' in req.body) {
      throw new AppError(
        400,
        'ROLE_FORBIDDEN_IN_REGISTER',
        'Không được phép chỉ định vai trò tài khoản khi đăng ký.',
      );
    }
    next();
  },
  validateBody(RegisterBodySchema),
  async (req, res) => {
    const body = req.body as z.infer<typeof RegisterBodySchema>;
    const result = await registerCustomer(prisma, {
      email: body.email,
      password: body.password,
      fullName: body.fullName,
      phone: body.phone ?? null,
    });
    res.status(201).json(result);
  },
);

authRouter.post('/login', authLimiter, validateBody(LoginBodySchema), async (req, res) => {
  const body = req.body as z.infer<typeof LoginBodySchema>;
  const result = await loginUser(prisma, body);
  res.status(200).json(result);
});

authRouter.post(
  '/logout',
  requireAuth,
  validateBody(LogoutBodySchema),
  async (req, res) => {
    const body = (req.body as z.infer<typeof LogoutBodySchema>) ?? {};
    const result = await logoutUser(prisma, {
      userId: req.user!.id,
      allDevices: body?.allDevices,
    });
    res.status(200).json(result);
  },
);

authRouter.get('/me', requireAuth, (req, res) => {
  res.status(200).json({ user: req.user });
});

authRouter.post(
  '/change-password',
  authLimiter,
  requireAuth,
  validateBody(ChangePasswordBodySchema),
  async (req, res) => {
    const body = req.body as z.infer<typeof ChangePasswordBodySchema>;
    const result = await changeUserPassword(prisma, {
      userId: req.user!.id,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
    });
    res.status(200).json(result);
  },
);
