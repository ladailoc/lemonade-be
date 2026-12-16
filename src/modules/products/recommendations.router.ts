import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { validateBody } from '../../middleware/validate';
import { getRecommendedTogetherProducts } from './recommendations.helper';

export const recommendationsRouter = Router();

const CartRecommendationsSchema = z
  .object({
    productIds: z.array(z.string().uuid()).min(1).max(30),
  })
  .strict();

recommendationsRouter.post('/cart', validateBody(CartRecommendationsSchema), async (req, res) => {
  const { productIds } = req.body as z.infer<typeof CartRecommendationsSchema>;
  const uniqueIds = Array.from(new Set(productIds));

  const sourceProducts = await prisma.product.findMany({
    where: { id: { in: uniqueIds }, isActive: true, category: { isActive: true } },
    select: { category: { select: { slug: true } } },
  });

  const items = await getRecommendedTogetherProducts(prisma, {
    excludeProductIds: uniqueIds,
    sourceCategorySlugs: Array.from(new Set(sourceProducts.map((p) => p.category.slug))),
    limit: 3,
  });

  res.status(200).json({ items });
});
