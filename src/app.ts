import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { getEnv } from './config/env';
import { AppError, errorHandler, notFoundHandler } from './middleware/error-handler';
import { generalApiLimiter } from './middleware/rate-limit';
import { requestLogger } from './middleware/request-logger';
import { accountRouter } from './modules/account/account.router';
import { adminRouter } from './modules/admin/admin.router';
import { authRouter } from './modules/auth/auth.controller';
import { cartRouter } from './modules/cart/cart.router';
import { categoriesRouter } from './modules/categories/categories.router';
import { chatRouter } from './modules/chat/chat.router';
import { configRouter } from './modules/config/config.router';
import { contentRouter } from './modules/content/content.router';
import { couponsRouter } from './modules/coupons/coupons.router';
import { healthRouter } from './modules/health/health.router';
import { notificationsRouter } from './modules/notifications/notifications.router';
import { ordersRouter } from './modules/orders/orders.controller';
import {
  internalJobsRouter,
  sandboxPaymentsRouter,
} from './modules/payments/payments.controller';
import { productsRouter } from './modules/products/products.router';
import { recommendationsRouter } from './modules/products/recommendations.router';
import { reviewsRouter } from './modules/reviews/reviews.router';
import { wishlistRouter } from './modules/wishlist/wishlist.router';

export function createApp() {
  const env = getEnv();
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      frameguard: { action: 'deny' },
      dnsPrefetchControl: { allow: false },
      noSniff: true,
    }),
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (env.CORS_ORIGINS.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new AppError(403, 'CORS_ORIGIN_FORBIDDEN', 'Origin không được phép truy cập.'));
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'Idempotency-Key',
        'X-Order-Token',
        'X-Chat-Token',
        'X-Simulator-Key',
        'X-Cron-Secret',
      ],
      credentials: false,
    }),
  );

  app.use(express.json({ limit: '100kb' }));
  app.use(requestLogger);

  app.use('/api', generalApiLimiter);

  app.use('/api/health', healthRouter);
  app.use('/api/site-config', configRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/account', accountRouter);
  app.use('/api/wishlist', wishlistRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/coupons', couponsRouter);
  app.use('/api/chat', chatRouter);
  app.use('/api/reviews', reviewsRouter);
  app.use('/api/recommendations', recommendationsRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/categories', categoriesRouter);
  app.use('/api/products', productsRouter);
  app.use('/api/cart', cartRouter);
  app.use('/api/orders', ordersRouter);
  app.use('/api/sandbox', sandboxPaymentsRouter);
  app.use('/api/internal/jobs', internalJobsRouter);
  app.use('/api', contentRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
