import { Router } from 'express';
import { getPublicSiteConfig } from '../../config/site-config';

export const configRouter = Router();

configRouter.get('/', (_req, res) => {
  res.status(200).json(getPublicSiteConfig());
});
