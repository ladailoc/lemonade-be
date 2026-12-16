import type {
  NotificationType,
  OrderHistoryActorType,
  OrderStatus,
  Prisma,
} from '@prisma/client';

export async function recordOrderStatusHistory(
  tx: Prisma.TransactionClient,
  params: {
    orderId: string;
    previousStatus: OrderStatus | null;
    newStatus: OrderStatus;
    actorType: OrderHistoryActorType;
    actorUserId?: string | null;
    eventKey: string;
    note?: string | null;
    createdAt?: Date;
  },
): Promise<void> {
  await tx.orderStatusHistory.upsert({
    where: {
      orderId_eventKey: {
        orderId: params.orderId,
        eventKey: params.eventKey,
      },
    },
    update: {},
    create: {
      orderId: params.orderId,
      previousStatus: params.previousStatus,
      newStatus: params.newStatus,
      actorType: params.actorType,
      actorUserId: params.actorUserId ?? null,
      eventKey: params.eventKey,
      note: params.note ?? null,
      ...(params.createdAt ? { createdAt: params.createdAt } : {}),
    },
  });
}

export async function createNotificationOnce(
  tx: Prisma.TransactionClient,
  params: {
    userId: string | null | undefined;
    type: NotificationType;
    title: string;
    message: string;
    referenceType?: string | null;
    referenceId?: string | null;
    actionUrl?: string | null;
    eventKey: string;
    createdAt?: Date;
  },
): Promise<void> {
  if (!params.userId) return;

  await tx.notification.upsert({
    where: {
      userId_eventKey: {
        userId: params.userId,
        eventKey: params.eventKey,
      },
    },
    update: {},
    create: {
      userId: params.userId,
      type: params.type,
      title: params.title,
      message: params.message,
      referenceType: params.referenceType ?? null,
      referenceId: params.referenceId ?? null,
      actionUrl: params.actionUrl ?? null,
      eventKey: params.eventKey,
      ...(params.createdAt ? { createdAt: params.createdAt } : {}),
    },
  });
}
