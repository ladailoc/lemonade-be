import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import {
  requireCronSecret,
  requireSimulatorAuth,
  setNoStoreHeaders,
} from '../../middleware/auth-tokens';
import { simulatorLimiter } from '../../middleware/rate-limit';
import { validateBody } from '../../middleware/validate';
import { runExpirationCleanupJob } from './payment-expiration.service';
import { simulateSandboxPayment } from './sandbox-simulator.service';

export const sandboxPaymentsRouter = Router();
export const internalJobsRouter = Router();

const SimulatePaymentBodySchema = z
  .object({
    orderCode: z.string().trim().min(5).max(32),
    paymentCode: z.string().trim().min(5).max(36),
    transactionId: z
      .string()
      .trim()
      .min(6, 'transactionId phải từ 6 ký tự.')
      .max(120, 'transactionId tối đa 120 ký tự.'),
    amount: z.number().int().positive('Số tiền phải là số nguyên dương.'),
    outcome: z.enum(['SUCCESS', 'FAIL', 'EXPIRE']),
    failureReason: z.string().trim().max(255).optional(),
  })
  .strict();

sandboxPaymentsRouter.use(setNoStoreHeaders);

sandboxPaymentsRouter.post(
  '/payments/simulate',
  simulatorLimiter,
  requireSimulatorAuth,
  validateBody(SimulatePaymentBodySchema),
  async (req, res) => {
    const body = req.body as z.infer<typeof SimulatePaymentBodySchema>;
    const result = await simulateSandboxPayment(prisma, body);
    res.status(200).json(result);
  },
);

internalJobsRouter.use(setNoStoreHeaders);

internalJobsRouter.post('/expire-payments', requireCronSecret, async (_req, res) => {
  const result = await runExpirationCleanupJob(prisma);
  res.status(200).json(result);
});
