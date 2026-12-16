import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { SITE_CONFIG } from '../../config/site-config';
import { AppError } from '../../middleware/error-handler';
import { contactLimiter, newsletterLimiter } from '../../middleware/rate-limit';
import { validateBody, validateQuery } from '../../middleware/validate';

export const contentRouter = Router();

const BlogQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(SITE_CONFIG.limits.maxPageSize)
      .default(10),
    featured: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
  })
  .strict();

const ContactBodySchema = z
  .object({
    fullName: z.string().trim().min(2, 'Họ tên phải từ 2 ký tự.').max(100),
    contactInfo: z.string().trim().min(5, 'Thông tin liên hệ phải từ 5 ký tự.').max(160),
    subject: z.string().trim().min(2, 'Chủ đề phải từ 2 ký tự.').max(160),
    message: z.string().trim().min(10, 'Nội dung phải từ 10 ký tự.').max(2000),
  })
  .strict();

const NewsletterBodySchema = z
  .object({
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email('Email không hợp lệ.')
      .max(160),
  })
  .strict();

contentRouter.get('/blog', validateQuery(BlogQuerySchema), async (_req, res) => {
  const query = res.locals.validatedQuery as z.infer<typeof BlogQuerySchema>;
  const where = {
    isPublished: true,
    ...(query.featured !== undefined ? { isFeatured: query.featured } : {}),
  };

  const skip = (query.page - 1) * query.pageSize;

  const [total, items] = await Promise.all([
    prisma.blogPost.count({ where }),
    prisma.blogPost.findMany({
      where,
      orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
      skip,
      take: query.pageSize,
      select: {
        id: true,
        title: true,
        slug: true,
        categoryName: true,
        excerpt: true,
        coverImageUrl: true,
        isFeatured: true,
        publishedAt: true,
      },
    }),
  ]);

  res.status(200).json({
    items,
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  });
});

contentRouter.get('/blog/:slug', async (req, res) => {
  const post = await prisma.blogPost.findFirst({
    where: {
      slug: req.params.slug,
      isPublished: true,
    },
    select: {
      id: true,
      title: true,
      slug: true,
      categoryName: true,
      excerpt: true,
      content: true,
      coverImageUrl: true,
      isFeatured: true,
      publishedAt: true,
    },
  });

  if (!post) {
    throw new AppError(404, 'BLOG_POST_NOT_FOUND', 'Không tìm thấy bài viết.');
  }

  res.status(200).json({ post });
});

contentRouter.post(
  '/contact',
  contactLimiter,
  validateBody(ContactBodySchema),
  async (req, res) => {
    const body = req.body as z.infer<typeof ContactBodySchema>;
    const created = await prisma.contactMessage.create({
      data: {
        fullName: body.fullName,
        contactInfo: body.contactInfo,
        subject: body.subject,
        message: body.message,
        status: 'NEW',
      },
      select: { id: true, status: true },
    });

    res.status(201).json({
      id: created.id,
      status: created.status,
      message: 'Cảm ơn bạn đã liên hệ LEMONADE. Chúng tôi sẽ phản hồi sớm nhất.',
    });
  },
);

contentRouter.post(
  '/newsletter',
  newsletterLimiter,
  validateBody(NewsletterBodySchema),
  async (req, res) => {
    const body = req.body as z.infer<typeof NewsletterBodySchema>;
    const existing = await prisma.newsletterSubscription.findUnique({
      where: { email: body.email },
      select: { id: true },
    });

    if (existing) {
      res.status(201).json({
        status: 'already_subscribed',
        message: 'Email này đã đăng ký nhận bản tin trước đó.',
      });
      return;
    }

    try {
      await prisma.newsletterSubscription.create({
        data: { email: body.email },
      });
      res.status(201).json({
        status: 'subscribed',
        message: 'Đăng ký nhận bản tin thành công!',
      });
    } catch (err: unknown) {
      // Handle race condition where duplicate email arrives concurrently
      if ((err as { code?: string })?.code === 'P2002') {
        res.status(201).json({
          status: 'already_subscribed',
          message: 'Email này đã đăng ký nhận bản tin trước đó.',
        });
        return;
      }
      throw err;
    }
  },
);
