import { createApp } from './app';
import { getEnv } from './config/env';
import { prisma } from './config/prisma';
import { startExpirationWorker, stopExpirationWorker } from './jobs/expiration-worker';

const env = getEnv();
const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(`[server] LEMONADE Backend listening on port ${env.PORT} (${env.NODE_ENV})`);
  startExpirationWorker();
});

async function shutdown(signal: string): Promise<void> {
  console.log(`[server] Received ${signal}, shutting down gracefully...`);
  stopExpirationWorker();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
