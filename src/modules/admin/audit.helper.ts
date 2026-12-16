import type { Prisma } from '@prisma/client';

export async function recordAdminAuditLog(
  tx: Prisma.TransactionClient,
  params: {
    adminUserId: string;
    action: string;
    entityType: string;
    entityId: string;
    changeSummary: Record<string, unknown>;
    createdAt?: Date;
  },
): Promise<void> {
  await tx.adminAuditLog.create({
    data: {
      adminUserId: params.adminUserId,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      changeSummary: params.changeSummary as Prisma.InputJsonValue,
      ...(params.createdAt ? { createdAt: params.createdAt } : {}),
    },
  });
}
