import { Router } from 'express';
import { prisma } from '../../config/prisma';

export const healthRouter = Router();

healthRouter.get('/', async (_req, res) => {
  const serverTime = new Date().toISOString();
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({
      status: 'ok',
      db: 'up',
      serverTime,
    });
  } catch {
    res.status(503).json({
      status: 'error',
      db: 'down',
      serverTime,
    });
  }
});
