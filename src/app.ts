import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { getEnv } from './config/env';
import { AppError, errorHandler, notFoundHandler } from './middleware/error-handler';
import { generalApiLimiter } from './middleware/rate-limit';
import { requestLogger } from './middleware/request-logger';
import { cartRouter } from './modules/cart/cart.router';
import { categoriesRouter } from './modules/categories/categories.router';
import { configRouter } from './modules/config/config.router';
import { contentRouter } from './modules/content/content.router';
import { healthRouter } from './modules/health/health.router';
import { ordersRouter } from './modules/orders/orders.controller';
import {
  internalJobsRouter,
  sandboxPaymentsRouter,
} from './modules/payments/payments.controller';
import { productsRouter } from './modules/products/products.router';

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
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Idempotency-Key',
        'X-Order-Token',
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
