import 'dotenv/config';
import { prisma } from '../config/prisma';
import {
  advanceOrderStatus,
  type FulfillmentTargetStatus,
} from '../modules/orders/order-status.service';

const VALID_TARGETS = new Set<FulfillmentTargetStatus>([
  'CONFIRMED',
  'PROCESSING',
  'SHIPPING',
  'COMPLETED',
]);

function parseArgs(argv: string[]): {
  orderCode: string;
  targetStatus: FulfillmentTargetStatus;
  codCollected: boolean;
} {
  let orderCode = '';
  let to = '';
  let codCollected = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--orderCode' && argv[i + 1]) {
      orderCode = argv[i + 1]!;
      i++;
    } else if (arg === '--to' && argv[i + 1]) {
      to = argv[i + 1]!.toUpperCase();
      i++;
    } else if (arg === '--codCollected') {
      codCollected = true;
    }
  }

  if (!orderCode || !VALID_TARGETS.has(to as FulfillmentTargetStatus)) {
    throw new Error(
      'Usage: tsx src/scripts/advance-order-status.ts --orderCode LMN-YYYYMMDD-XXXXXX --to CONFIRMED|PROCESSING|SHIPPING|COMPLETED [--codCollected]',
    );
  }

  return {
    orderCode,
    targetStatus: to as FulfillmentTargetStatus,
    codCollected,
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const updated = await advanceOrderStatus(prisma, {
    orderCode: args.orderCode,
    targetStatus: args.targetStatus,
    codCollected: args.codCollected,
  });

  console.log('[advance-order-status] Updated:', JSON.stringify(updated, null, 2));
}

main()
  .catch((err) => {
    console.error('[advance-order-status] Failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
