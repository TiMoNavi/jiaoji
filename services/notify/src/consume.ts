import type { Db } from "@jiaoji/db";
import type { NotificationRequest } from "@jiaoji/schema";
import { createConsumer, type ConsumerOptions, type EventTx } from "@jiaoji/service-kit";
import { eq, isNull, or, sql } from "drizzle-orm";
import type { Redis } from "ioredis";
import { now, type NotifySources } from "./access";
import { deliveryQueue, notifications } from "./db";

async function stage(tx: EventTx, sourceId: string, request: NotificationRequest, at: Date) {
  const audience = request.recipient_ids;
  if (audience.length === 0) return;
  await tx
    .insert(deliveryQueue)
    .values({
      sourceId,
      eventId: request.event_id,
      kind: request.kind,
      targetId: request.target_id,
      version: request.version,
      occurredAt: new Date(request.occurred_at),
      recipientIds: typeof audience === "string" ? null : [...new Set(audience)],
      retryAt: at,
    })
    .onConflictDoNothing();
}

async function eraseInbox(tx: EventTx, userId: string) {
  const recipients = deliveryQueue.recipientIds;
  // 正在查名单的投递任务必须重读，防止注销清理之后又写回该人的消息。
  await tx
    .update(deliveryQueue)
    .set({
      recipientIds: sql`array_remove(${recipients},${userId}::uuid)`,
      revision: sql`${deliveryQueue.revision}+1`,
    })
    .where(or(isNull(recipients), sql`${userId}::uuid = ANY(${recipients})`));
  await tx.delete(notifications).where(eq(notifications.recipientId, userId));
}

async function stagePhase(
  tx: EventTx,
  id: string,
  eventId: string,
  version: number | undefined,
  at: Date,
) {
  if (!version) return;
  await stage(
    tx,
    id,
    {
      event_id: eventId,
      kind: "phase",
      target_id: eventId,
      version,
      occurred_at: at.toISOString(),
      recipient_ids: "active",
    },
    at,
  );
}

export function createNotifyConsumer(
  db: Db,
  redis: Redis,
  sources: NotifySources,
  options: Pick<ConsumerOptions, "stream" | "instance" | "retryAfterMs"> = {},
) {
  return createConsumer({
    ...options,
    db,
    redis,
    name: "notify-inbox",
    handlers: {
      "notification.requested": ({ id, payload }, tx) => stage(tx, id, payload, now(sources)),
      "event.phase.changed": async ({ id, payload }, tx) => {
        if (!payload.silent)
          await stagePhase(tx, id, payload.event_id, payload.phase_version, now(sources));
      },
      "event.deleted": async ({ payload }, tx) => {
        await tx.delete(deliveryQueue).where(eq(deliveryQueue.eventId, payload.event_id));
        await tx.delete(notifications).where(eq(notifications.eventId, payload.event_id));
      },
      "account.deletion_requested": async ({ payload }, tx) => {
        const { deleting } = await sources.identity.isDeleting({ user_id: payload.user_id });
        if (deleting) await eraseInbox(tx, payload.user_id);
      },
    },
  });
}

/** 消费组在重启时若还不可用，先让列表和已入库的积压正常工作，轮询会重新建组。 */
export function notificationPoll(consumer: ReturnType<typeof createConsumer>) {
  let ready = false;
  return async () => {
    if (!ready) await consumer.ensureGroup();
    ready = true;
    try {
      return await consumer.poll();
    } catch (error) {
      ready = false;
      throw error;
    }
  };
}
