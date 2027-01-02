import type { Db } from "@jiaoji/db";
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import { activityFeedback as forms, feedbackTotals } from "../db";
import { eventWindows, retentionMs, type FeedbackRuntime } from "./access";

type Cleanup = Pick<FeedbackRuntime, "db" | "events" | "clock">;

/** 匿名汇总已在每次保存时更新，不因注销或清理再次增减。 */
export async function eraseFeedback(tx: Pick<Db, "delete">, userId: string) {
  await tx.delete(forms).where(eq(forms.userId, userId));
}

export async function removeEventFeedback(tx: Pick<Db, "delete">, eventId: string) {
  await tx.delete(forms).where(eq(forms.eventId, eventId));
  await tx.delete(feedbackTotals).where(eq(feedbackTotals.eventId, eventId));
}

export async function removeInstanceFeedback(
  tx: Pick<Db, "delete">,
  eventId: string,
  instanceId: string,
) {
  await tx.delete(forms).where(and(eq(forms.eventId, eventId), eq(forms.instanceId, instanceId)));
  await tx
    .delete(feedbackTotals)
    .where(and(eq(feedbackTotals.eventId, eventId), eq(feedbackTotals.instanceId, instanceId)));
}

async function expired(runtime: Cleanup, ids: string[]) {
  const events = await eventWindows(runtime, ids);
  const before = runtime.clock().getTime() - retentionMs;
  return ids.filter((id) => {
    const event = events.get(id);
    return (
      event?.status === "published" && event.ends_at !== null && Date.parse(event.ends_at) <= before
    );
  });
}

/** 始终向 event 核对最新结束时间。未知场次留待重查，失败后下轮接着清。 */
export async function expireFeedback(runtime: Cleanup): Promise<number> {
  const size = 100;
  const { db } = runtime;
  let after: string | undefined;
  let count = 0;
  for (;;) {
    const rows = await db
      .selectDistinct({ id: forms.eventId })
      .from(forms)
      .where(after ? gt(forms.eventId, after) : undefined)
      .orderBy(asc(forms.eventId))
      .limit(size);
    if (!rows.length) return count;
    const ids = await expired(
      runtime,
      rows.map((row) => row.id),
    );
    if (ids.length) {
      const cleared = await db
        .delete(forms)
        .where(inArray(forms.eventId, ids))
        .returning({ id: forms.eventId });
      count += cleared.length;
    }
    if (rows.length < size) return count;
    after = rows.at(-1)!.id;
  }
}
