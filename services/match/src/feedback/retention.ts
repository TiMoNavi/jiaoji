import type { Db } from "@jiaoji/db";
import { eq } from "drizzle-orm";
import { feedbackTotals, meetingFeedback, sharingFeedback } from "../db";
import { eventEnd, lockOwner, retentionPeriod } from "../needs/access";
import {
  deadline,
  lockFeedback,
  protectFeedback,
  type FeedbackSources,
  type Transaction,
} from "./access";
import { computeSections, frozen } from "./summary";

async function clearRows(tx: Transaction, eventId: string) {
  await tx.delete(meetingFeedback).where(eq(meetingFeedback.eventId, eventId));
  await tx.delete(sharingFeedback).where(eq(sharingFeedback.eventId, eventId));
}

async function archive(db: Db, sources: FeedbackSources, eventId: string, clock: () => Date) {
  return db.transaction(async (tx) => {
    await lockFeedback(tx, eventId, true);
    // 取得独占锁后再核截止，避免活动改期或另一实例已经清理。
    if (+clock() < (await deadline(sources, eventId))) return 0;
    return freezeFeedback(tx, sources, eventId);
  });
}

/** 调用方持有本场独占锁并核对结束时间后才可冻结，未回答也要保留分母。 */
export async function freezeFeedback(tx: Transaction, sources: FeedbackSources, eventId: string) {
  if (await frozen(tx, eventId)) return 0;
  const sections = await computeSections(tx, sources, eventId);
  await tx.insert(feedbackTotals).values({ eventId, sections });
  await clearRows(tx, eventId);
  return 1;
}

/** 在签到和报名明细清理之前调用。失败保留明细供重试，不以空名单冻结错误的汇总。 */
export function purgeExpiredFeedback(
  db: Db,
  sources: FeedbackSources,
  clock: () => Date = () => new Date(),
) {
  return protectFeedback(async () => {
    const meetings = await db.selectDistinct({ id: meetingFeedback.eventId }).from(meetingFeedback);
    const shares = await db.selectDistinct({ id: sharingFeedback.eventId }).from(sharingFeedback);
    const ids = [...new Set([...meetings, ...shares].map((row) => row.id))];
    let archived = 0;
    for (let i = 0; i < ids.length; i += 100) {
      const event_ids = ids.slice(i, i + 100);
      const { events } = await sources.events.gates({ event_ids });
      for (const row of events) {
        if (
          row.status === "published" &&
          event_ids.includes(row.id) &&
          +clock() >= eventEnd(row) + retentionPeriod
        )
          archived += await archive(db, sources, row.id, clock);
      }
    }
    return archived;
  });
}

export async function eraseAccountFeedback(
  tx: Transaction,
  identity: FeedbackSources["identity"],
  userId: string,
) {
  await lockOwner(tx, userId);
  if ((await identity.isDeleting({ user_id: userId })).deleting !== true) return;
  await clearOwnerFeedback(tx, userId);
}

export async function clearOwnerFeedback(tx: Transaction, userId: string) {
  await tx.delete(meetingFeedback).where(eq(meetingFeedback.userId, userId));
  await tx.delete(sharingFeedback).where(eq(sharingFeedback.userId, userId));
}

export async function removeEventFeedback(tx: Transaction, eventId: string) {
  await lockFeedback(tx, eventId, true);
  await clearRows(tx, eventId);
  await tx.delete(feedbackTotals).where(eq(feedbackTotals.eventId, eventId));
}
