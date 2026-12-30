import type { Db } from "@jiaoji/db";
import { isExportReminder, type InternalApi, type NOTIFY_DELIVERY } from "@jiaoji/schema";
import { log, type EventTx } from "@jiaoji/service-kit";
import { and, asc, eq, gt, gte, lte, inArray, not, or, sql } from "drizzle-orm";
import {
  cancellationRecipient,
  currentPhase,
  eventStatus,
  memberOf,
  now,
  sameAdmission,
  type NotifySources,
} from "./access";
import { deliveryQueue, notifications, type Job } from "./db";

async function filterRecipients(ids: string[], accepts: (id: string) => Promise<boolean>) {
  const approved: string[] = [];
  for (let start = 0; start < ids.length; start += 8) {
    const batch = ids.slice(start, start + 8);
    const results = await Promise.all(batch.map(accepts));
    approved.push(...batch.filter((_, index) => results[index]));
  }
  return approved;
}

function addressedByEvent(job: Job) {
  return (
    job.kind === "approval" ||
    job.kind === "event_cancelled" ||
    job.kind === "event_change" ||
    job.kind === "waitlist_promoted" ||
    (job.kind === "announcement" && job.targetId === job.eventId && job.recipientIds !== null)
  );
}

// 保存时已经锁定受众。取消后 activeMembers 为空，只能逐个核对原报名记录。
async function addressed(job: Job, sources: NotifySources) {
  if (!job.recipientIds || job.targetId !== job.eventId) return [];
  return filterRecipients(job.recipientIds, async (id) => {
    const member = await memberOf(sources, id, job.eventId);
    if (!member) return false;
    if (job.kind === "approval") return sameAdmission(member, job);
    if (job.kind === "event_cancelled") return cancellationRecipient(member, job.eventId);
    return (
      member.event_id === job.eventId &&
      member.role === "member" &&
      member.state === "active" &&
      sameAdmission(member, job)
    );
  });
}

async function audience(job: Job, sources: NotifySources) {
  const event_id = job.eventId;
  if (addressedByEvent(job)) return addressed(job, sources);
  if (isExportReminder(job.kind)) {
    if (job.recipientIds !== null || job.targetId !== event_id) return [];
    const { ids } = await sources.signups.managers({ event_id });
    return [...new Set(ids)];
  }
  const { ids } = await sources.signups.activeMembers({ event_id });
  const active = new Set(ids);
  if (job.recipientIds === null) return [...active];
  return job.recipientIds.filter((id) => active.has(id));
}

/** 消费延迟时重新核对，避免在导出窗口结束后补发。 */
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

function needsTarget(job: Job) {
  return (
    isExportReminder(job.kind) ||
    job.kind === "activity_update" ||
    job.kind === "event_cancelled" ||
    job.kind === "event_change" ||
    (job.kind === "announcement" && addressedByEvent(job))
  );
}

async function recipients(job: Job, sources: NotifySources) {
  const introduction = job.kind === "introduction" || job.kind === "introduction_result";
  if (introduction && job.recipientIds?.length !== 1) return [];
  if (job.kind === "activity_update" && !job.recipientIds) return [];
  const status = job.kind === "event_cancelled" ? "cancelled" : "published";
  if (job.recipientIds?.length === 0 || (await eventStatus(sources, job.eventId)) !== status)
    return [];
  if (job.kind === "phase" && !(await currentPhase(sources, job))) return [];
  const ids = await audience(job, sources);
  if (!ids.length) return [];
  const { cards } = await sources.identity.cards({ ids });
  const eligible = new Set(
    cards.filter((person) => person.status === "active").map((person) => person.id),
  );
  const selected = ids.filter((id) => eligible.has(id));
  if (!needsTarget(job) || !selected.length) return selected;
  if (!sources.notificationTarget) throw new Error("暂时无法核对收件人权限");
  return filterRecipients(selected, (id) => stillRelevant(job, sources, id));
}

function unchanged(job: Job) {
  return and(eq(deliveryQueue.sourceId, job.sourceId), eq(deliveryQueue.revision, job.revision));
}

/** 同场所有新增内容共用每人十分钟一次的上限。积压后按实际投递时间计。 */
async function notified(tx: EventTx, job: Job, at: Date) {
  const newer = and(
    eq(notifications.targetId, job.targetId),
    job.kind === "event_change"
      ? eq(notifications.version, job.version)
      : gte(notifications.version, job.version),
  );
  const recent =
    job.kind === "activity_update"
      ? gt(notifications.occurredAt, new Date(at.getTime() - 600_000))
      : undefined;
  const sent = await tx
    .select({ recipient: notifications.recipientId })
    .from(notifications)
    .where(
      and(
        eq(notifications.eventId, job.eventId),
        eq(notifications.kind, job.kind),
        or(newer, recent),
      ),
    );
  return new Set(sent.map((row) => row.recipient));
}

async function deliver(tx: EventTx, job: Job, ids: string[], at: Date) {
  // 同一活动的两个投递器不能同时判定旧版本仍然有效。
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"notify:" + job.eventId}))`);
  const claimed = await tx
    .delete(deliveryQueue)
    .where(unchanged(job))
    .returning({ id: deliveryQueue.sourceId });
  if (!claimed.length || !ids.length) return;
  const seen = await notified(tx, job, at);
  const remaining = ids.filter((id) => !seen.has(id));
  const { sourceId, eventId, kind, targetId, version, occurredAt } = job;
  for (let offset = 0; offset < remaining.length; offset += 500) {
    const rows = remaining.slice(offset, offset + 500).map((recipientId) => ({
      sourceId,
      eventId,
      kind,
      targetId,
      version,
      occurredAt: kind === "activity_update" ? at : occurredAt,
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

// 只有单收件人的介绍进入待核队列。旧的空名单、多收件人等异常任务仍由普通循环丢弃。
const needsReview = and(
  inArray(deliveryQueue.kind, ["introduction", "introduction_result"]),
  sql`coalesce(cardinality(${deliveryQueue.recipientIds}), 0) = 1`,
)!;

async function due(db: Db, sources: NotifySources, review: boolean) {
  const [job] = await db
    .select()
    .from(deliveryQueue)
    .where(and(lte(deliveryQueue.retryAt, now(sources)), review ? needsReview : not(needsReview)))
    .orderBy(asc(deliveryQueue.retryAt), asc(deliveryQueue.sourceId))
    .limit(1);
  return job;
}

async function finish(db: Db, sources: NotifySources, job: Job, expired: boolean) {
  try {
    const ids = expired ? [] : await recipients(job, sources);
    await db.transaction((tx) => deliver(tx, job, ids, now(sources)));
  } catch {
    await retryLater(db, job, now(sources));
  }
}

export async function flushDelivery(db: Db, sources: NotifySources) {
  const job = await due(db, sources, false);
  if (!job) return 0;
  await finish(db, sources, job, false);
  return 1;
}

type Delivery = InternalApi<typeof NOTIFY_DELIVERY>;

async function candidate(db: Db, sources: NotifySources) {
  const job = await due(db, sources, true);
  if (!job || (job.kind !== "introduction" && job.kind !== "introduction_result")) return null;
  return {
    source_id: job.sourceId,
    revision: job.revision,
    kind: job.kind,
    event_id: job.eventId,
    user_id: job.recipientIds![0]!,
    target_id: job.targetId,
    version: job.version,
  };
}

export function deliveryApi(db: Db, sources: NotifySources): Delivery {
  return {
    async deliveryCandidate() {
      return { job: await candidate(db, sources) };
    },
    async settleDelivery(input) {
      const [job] = await db
        .select()
        .from(deliveryQueue)
        .where(
          and(
            needsReview,
            eq(deliveryQueue.sourceId, input.source_id),
            eq(deliveryQueue.revision, input.revision),
            eq(deliveryQueue.eventId, input.event_id),
            eq(deliveryQueue.kind, input.kind),
            eq(deliveryQueue.targetId, input.target_id),
            eq(deliveryQueue.version, input.version),
            lte(deliveryQueue.retryAt, now(sources)),
          ),
        );
      // 账号清理、其他投递者和更晚的重试均会使原版本失效。
      if (!job || job.recipientIds?.[0] !== input.user_id) return {};
      if (input.status === "retry") await retryLater(db, job, now(sources));
      else await finish(db, sources, job, input.status === "expired");
      return {};
    },
  };
}
