import { Router } from 'express';
import { setNoStoreHeaders } from '../../middleware/auth-tokens';
import { requireAdmin, requireAuth } from '../../middleware/jwt-auth';
import { adminCatalogRouter } from './admin-catalog.router';
import { adminChatRouter } from './admin-chat.router';
import { adminOpsRouter } from './admin-ops.router';
import { adminOrdersRouter } from './admin-orders.router';

export const adminRouter = Router();

adminRouter.use(setNoStoreHeaders);
adminRouter.use(requireAuth);
adminRouter.use(requireAdmin);

adminRouter.use('/orders', adminOrdersRouter);
adminRouter.use('/chat', adminChatRouter);
adminRouter.use('/', adminCatalogRouter);
adminRouter.use('/', adminOpsRouter);
