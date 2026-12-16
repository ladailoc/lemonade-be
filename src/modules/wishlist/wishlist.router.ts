import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { setNoStoreHeaders } from '../../middleware/auth-tokens';
import { requireAuth } from '../../middleware/jwt-auth';
import { validateBody, validateParams } from '../../middleware/validate';
import {
  addWishlistItem,
  getUserWishlist,
  mergeWishlistItems,
  removeWishlistItem,
} from './wishlist.service';

export const wishlistRouter = Router();

const ProductIdParamSchema = z
  .object({
    productId: z.string().uuid('productId phải là UUID hợp lệ.'),
  })
  .strict();

const MergeWishlistBodySchema = z
  .object({
    productIds: z
      .array(z.string().uuid('Mỗi productId phải là UUID hợp lệ.'))
      .max(50, 'Tối đa 50 sản phẩm khi đồng bộ danh sách yêu thích.'),
  })
  .strict();

wishlistRouter.use(setNoStoreHeaders);
wishlistRouter.use(requireAuth);

wishlistRouter.get('/', async (req, res) => {
  const result = await getUserWishlist(prisma, req.user!.id);
  res.status(200).json(result);
});

wishlistRouter.post('/merge', validateBody(MergeWishlistBodySchema), async (req, res) => {
  const body = req.body as z.infer<typeof MergeWishlistBodySchema>;
  const result = await mergeWishlistItems(prisma, {
    userId: req.user!.id,
    productIds: body.productIds,
  });
  res.status(200).json(result);
});

wishlistRouter.put('/:productId', validateParams(ProductIdParamSchema), async (req, res) => {
  const params = res.locals.validatedParams as z.infer<typeof ProductIdParamSchema>;
  const result = await addWishlistItem(prisma, {
    userId: req.user!.id,
    productId: params.productId,
  });
  res.status(200).json(result);
});

wishlistRouter.delete('/:productId', validateParams(ProductIdParamSchema), async (req, res) => {
  const params = res.locals.validatedParams as z.infer<typeof ProductIdParamSchema>;
  const result = await removeWishlistItem(prisma, {
    userId: req.user!.id,
    productId: params.productId,
  });
  res.status(200).json(result);
});
