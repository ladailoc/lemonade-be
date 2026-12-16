import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { SITE_CONFIG } from '../../config/site-config';
import { setNoStoreHeaders } from '../../middleware/auth-tokens';
import { requireAuth } from '../../middleware/jwt-auth';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import {
  createUserAddress,
  deleteUserAddress,
  getAccountOrderDetail,
  getAccountOrders,
  getAccountProfile,
  listUserAddresses,
  setDefaultUserAddress,
  updateAccountProfile,
  updateUserAddress,
} from './account.service';

export const accountRouter = Router();

const UpdateProfileBodySchema = z
  .object({
    fullName: z.string().trim().min(2, 'Họ tên phải từ 2 ký tự.').max(100).optional(),
    phone: z.union([z.string().trim().max(25), z.literal('')]).nullable().optional(),
  })
  .strict()
  .refine((data) => data.fullName !== undefined || data.phone !== undefined, {
    message: 'Vui lòng cung cấp ít nhất một thông tin cần cập nhật.',
  });

const AccountOrdersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(SITE_CONFIG.limits.maxPageSize)
      .default(12),
    status: z
      .enum([
        'PENDING_PAYMENT',
        'PLACED',
        'CONFIRMED',
        'PROCESSING',
        'SHIPPING',
        'COMPLETED',
        'CANCELLED',
      ])
      .optional(),
  })
  .strict();

const OrderCodeParamSchema = z
  .object({
    orderCode: z.string().trim().min(5).max(32),
  })
  .strict();

const AddressIdParamSchema = z
  .object({
    id: z.string().uuid('ID địa chỉ phải là UUID hợp lệ.'),
  })
  .strict();

const CreateAddressBodySchema = z
  .object({
    recipientName: z.string().trim().min(2, 'Tên người nhận phải từ 2 ký tự.').max(100),
    recipientPhone: z.string().trim().min(9, 'Số điện thoại không hợp lệ.').max(25),
    province: z.string().trim().min(2, 'Vui lòng chọn Tỉnh/Thành phố.').max(100),
    addressDetail: z
      .string()
      .trim()
      .min(5, 'Địa chỉ chi tiết phải từ 5 ký tự.')
      .max(255),
    label: z.string().trim().min(1).max(40).optional(),
    isDefault: z.boolean().optional(),
  })
  .strict();

const UpdateAddressBodySchema = z
  .object({
    recipientName: z.string().trim().min(2, 'Tên người nhận phải từ 2 ký tự.').max(100).optional(),
    recipientPhone: z.string().trim().min(9, 'Số điện thoại không hợp lệ.').max(25).optional(),
    province: z.string().trim().min(2, 'Vui lòng chọn Tỉnh/Thành phố.').max(100).optional(),
    addressDetail: z
      .string()
      .trim()
      .min(5, 'Địa chỉ chi tiết phải từ 5 ký tự.')
      .max(255)
      .optional(),
    label: z.string().trim().min(1).max(40).optional(),
    isDefault: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.recipientName !== undefined ||
      data.recipientPhone !== undefined ||
      data.province !== undefined ||
      data.addressDetail !== undefined ||
      data.label !== undefined ||
      data.isDefault !== undefined,
    { message: 'Vui lòng cung cấp ít nhất một trường cần cập nhật.' },
  );

accountRouter.use(setNoStoreHeaders);
accountRouter.use(requireAuth);

accountRouter.get('/profile', async (req, res) => {
  const result = await getAccountProfile(prisma, req.user!.id);
  res.status(200).json(result);
});

accountRouter.patch('/profile', validateBody(UpdateProfileBodySchema), async (req, res) => {
  const body = req.body as z.infer<typeof UpdateProfileBodySchema>;
  const result = await updateAccountProfile(prisma, {
    userId: req.user!.id,
    fullName: body.fullName,
    phone: body.phone,
  });
  res.status(200).json(result);
});

accountRouter.get('/orders', validateQuery(AccountOrdersQuerySchema), async (req, res) => {
  const query = res.locals.validatedQuery as z.infer<typeof AccountOrdersQuerySchema>;
  const result = await getAccountOrders(prisma, {
    userId: req.user!.id,
    page: query.page,
    pageSize: query.pageSize,
    status: query.status,
  });
  res.status(200).json(result);
});

accountRouter.get(
  '/orders/:orderCode',
  validateParams(OrderCodeParamSchema),
  async (req, res) => {
    const params = res.locals.validatedParams as z.infer<typeof OrderCodeParamSchema>;
    const result = await getAccountOrderDetail(prisma, {
      userId: req.user!.id,
      orderCode: params.orderCode,
    });
    res.status(200).json(result);
  },
);

accountRouter.get('/addresses', async (req, res) => {
  const result = await listUserAddresses(prisma, req.user!.id);
  res.status(200).json(result);
});

accountRouter.post('/addresses', validateBody(CreateAddressBodySchema), async (req, res) => {
  const body = req.body as z.infer<typeof CreateAddressBodySchema>;
  const result = await createUserAddress(prisma, {
    userId: req.user!.id,
    recipientName: body.recipientName,
    recipientPhone: body.recipientPhone,
    province: body.province,
    addressDetail: body.addressDetail,
    label: body.label,
    isDefault: body.isDefault,
  });
  res.status(201).json(result);
});

accountRouter.patch(
  '/addresses/:id',
  validateParams(AddressIdParamSchema),
  validateBody(UpdateAddressBodySchema),
  async (req, res) => {
    const params = res.locals.validatedParams as z.infer<typeof AddressIdParamSchema>;
    const body = req.body as z.infer<typeof UpdateAddressBodySchema>;
    const result = await updateUserAddress(prisma, {
      userId: req.user!.id,
      addressId: params.id,
      recipientName: body.recipientName,
      recipientPhone: body.recipientPhone,
      province: body.province,
      addressDetail: body.addressDetail,
      label: body.label,
      isDefault: body.isDefault,
    });
    res.status(200).json(result);
  },
);

accountRouter.patch(
  '/addresses/:id/default',
  validateParams(AddressIdParamSchema),
  async (req, res) => {
    const params = res.locals.validatedParams as z.infer<typeof AddressIdParamSchema>;
    const result = await setDefaultUserAddress(prisma, {
      userId: req.user!.id,
      addressId: params.id,
    });
    res.status(200).json(result);
  },
);

accountRouter.delete(
  '/addresses/:id',
  validateParams(AddressIdParamSchema),
  async (req, res) => {
    const params = res.locals.validatedParams as z.infer<typeof AddressIdParamSchema>;
    const result = await deleteUserAddress(prisma, {
      userId: req.user!.id,
      addressId: params.id,
    });
    res.status(200).json(result);
  },
);
