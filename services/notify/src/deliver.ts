import type { Db } from "@jiaoji/db";
import { isExportReminder } from "@jiaoji/schema";
import { log, type EventTx } from "@jiaoji/service-kit";
import { and, asc, eq, gte, lte, sql } from "drizzle-orm";
import { currentPhase, now, published, type NotifySources } from "./access";
import { deliveryQueue, notifications, type Job } from "./db";

async function audience(job: Job, sources: NotifySources) {
  const event_id = job.eventId;
  if (isExportReminder(job.kind)) {
    if (job.recipientIds !== null || job.targetId !== event_id) return [];
    const { ids } = await sources.signups.managers({ event_id });
    return [...new Set(ids)];
  }
  const { ids } = await sources.signups.activeMembers({ event_id });
  const active = new Set(ids);
  if (job.recipientIds === null) return [...active];
  const selected = job.recipientIds.filter((id) => active.has(id));
  if (job.kind === "approval") {
    // 本人可收到未获批、被移出的进度，但不能仅凭业务传入的账号向陌生人发信。
    for (const user_id of job.recipientIds) {
      if (active.has(user_id)) continue;
      const { member } = await sources.signups.membership({ event_id, user_id });
      if (member) selected.push(user_id);
    }
  }
  return selected;
}

/** 消费延迟时重新核对，避免在介绍撤销或导出窗口结束后补发。 */
async function stillRelevant(job: Job, sources: NotifySources, userId: string) {
  const result = await sources.notificationTarget?.({
    event_id: job.eventId,
    user_id: userId,
    target_id: job.targetId,
    version: job.version,
    kind: job.kind,
  });
  return result?.available === true;
}

async function managerRecipients(job: Job, sources: NotifySources, ids: string[]) {
  if (!sources.notificationTarget) throw new Error("暂时无法核对收件人权限");
  const approved: string[] = [];
  for (let start = 0; start < ids.length; start += 8) {
    const batch = ids.slice(start, start + 8);
    const results = await Promise.all(batch.map((id) => stillRelevant(job, sources, id)));
    approved.push(...batch.filter((_, index) => results[index]));
  }
  return approved;
}

async function recipients(job: Job, sources: NotifySources) {
  const introduction = job.kind === "introduction" || job.kind === "introduction_result";
  if (introduction && job.recipientIds?.length !== 1) return [];
  if (job.recipientIds?.length === 0 || !(await published(sources, job.eventId))) return [];
  if (job.kind === "phase" && !(await currentPhase(sources, job))) return [];
  if (job.kind === "approval" && job.targetId !== job.eventId) return [];
  const ids = await audience(job, sources);
  if (!ids.length) return [];
  const { cards } = await sources.identity.cards({ ids });
  const eligible = new Set(
    cards.filter((person) => person.status === "active").map((person) => person.id),
  );
  const selected = ids.filter((id) => eligible.has(id));
  if (introduction && selected[0] && !(await stillRelevant(job, sources, selected[0]))) return [];
  return isExportReminder(job.kind) ? managerRecipients(job, sources, selected) : selected;
}

function unchanged(job: Job) {
  return and(eq(deliveryQueue.sourceId, job.sourceId), eq(deliveryQueue.revision, job.revision));
}

async function notified(tx: EventTx, job: Job) {
  const sent = await tx
    .select({ recipient: notifications.recipientId })
    .from(notifications)
    .where(
      and(
        eq(notifications.eventId, job.eventId),
        eq(notifications.kind, job.kind),
        eq(notifications.targetId, job.targetId),
        gte(notifications.version, job.version),
      ),
    );
  return new Set(sent.map((row) => row.recipient));
}

async function deliver(tx: EventTx, job: Job, ids: string[]) {
  // 同一活动的两个投递器不能同时判定旧版本仍然有效。
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"notify:" + job.eventId}))`);
  const claimed = await tx
    .delete(deliveryQueue)
    .where(unchanged(job))
    .returning({ id: deliveryQueue.sourceId });
  if (!claimed.length || !ids.length) return;
  const seen = await notified(tx, job);
  const remaining = ids.filter((id) => !seen.has(id));
  const { sourceId, eventId, kind, targetId, version, occurredAt } = job;
  for (let offset = 0; offset < remaining.length; offset += 500) {
    const rows = remaining.slice(offset, offset + 500).map((recipientId) => ({
      sourceId,
      eventId,
      kind,
      targetId,
      version,
      occurredAt,
      recipientId,
    }));
    await tx.insert(notifications).values(rows).onConflictDoNothing();
  }
}

async function retryLater(db: Db, job: Job, at: Date) {
  const backoff = Math.min(60_000, 2_000 * 2 ** Math.min(job.attempts, 5));
  await db
    .update(deliveryQueue)
    .set({
      retryAt: new Date(at.getTime() + backoff),
      attempts: job.attempts + 1,
      revision: job.revision + 1,
    })
    .where(unchanged(job));
  log("warn", "通知投递暂不可用，已安排重试", { attempt: job.attempts + 1 });
}

export async function flushDelivery(db: Db, sources: NotifySources) {
  const [job] = await db
    .select()
    .from(deliveryQueue)
    .where(lte(deliveryQueue.retryAt, now(sources)))
    .orderBy(asc(deliveryQueue.retryAt), asc(deliveryQueue.sourceId))
    .limit(1);
  if (!job) return 0;
  try {
    const ids = await recipients(job, sources);
    await db.transaction((tx) => deliver(tx, job, ids));
  } catch {
    await retryLater(db, job, now(sources));
  }
  return 1;
}
