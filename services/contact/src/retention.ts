import type { Db } from "@jiaoji/db";
import { and, asc, count, eq, gt, inArray, isNotNull, or, sql } from "drizzle-orm";
import { contactGrants as grants, introductionTotals as totals } from "./db";
import { gatePageSize, introductionRetention, publishedEnds, type Directory } from "./scope";

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Cleanup = { db: Db; events: Directory["events"]; clock: () => Date };
type Selection = { userId: string } | { events: string[] };
type Archived = Pick<typeof grants.$inferSelect, "id" | "eventId" | "via" | "status" | "revokedAt">;
const batchSize = 1_000;

/** 明细和匿名数必须在同一条查询内读取，避免清理恰在中途提交导致重计或漏计。 */
export async function introductionCounts(db: Db, eventId: string) {
  const archived = db
    .select({ sent: totals.sent, accepted: totals.accepted })
    .from(totals)
    .where(eq(totals.eventId, eventId));
  const counts = await db
    .select({
      sent: count(),
      accepted:
        sql<number>`count(*) filter (where ${grants.status} in ('accepted','disconnected'))`.mapWith(
          Number,
        ),
    })
    .from(grants)
    .where(and(eq(grants.eventId, eventId), eq(grants.via, "request")))
    .unionAll(archived);
  return counts.reduce(
    (sum, row) => ({
      sent: sum.sent + row.sent,
      accepted: sum.accepted + row.accepted,
    }),
    { sent: 0, accepted: 0 },
  );
}

async function accumulate(tx: Transaction, rows: Archived[]) {
  const byEvent = new Map<string, typeof totals.$inferInsert>();
  for (const row of rows) {
    if (!row.eventId || row.via !== "request") continue;
    const value = byEvent.get(row.eventId) ?? { eventId: row.eventId, sent: 0, accepted: 0 };
    value.sent++;
    if (row.status === "accepted" || row.status === "disconnected") value.accepted++;
    byEvent.set(row.eventId, value);
  }
  const values = [...byEvent.keys()].sort().map((event) => byEvent.get(event)!);
  for (let start = 0; start < values.length; start += batchSize) {
    await tx
      .insert(totals)
      .values(values.slice(start, start + batchSize))
      .onConflictDoUpdate({
        target: totals.eventId,
        set: {
          sent: sql`${totals.sent} + excluded.sent`,
          accepted: sql`${totals.accepted} + excluded.accepted`,
        },
      });
  }
}

async function detach(tx: Transaction, ids: string[]) {
  if (!ids.length) return;
  // 保留原授权编号，双方可继续查看、撤销和双向去重，无法从中恢复本场来源。
  await tx
    .update(grants)
    .set({
      eventId: null,
      message: null,
      initiallyBlank: false,
      supplemented: false,
      recommendationId: null,
      requestId: null,
      requesterAdmissionId: null,
      targetAdmissionId: null,
    })
    .where(inArray(grants.id, ids));
}

/** 注销和到期按同一顺序锁定实际归属行。排队后已删除的行或已脱钩的场次不再累计。 */
export async function archiveGrants(tx: Transaction, selection: Selection) {
  const erase = "userId" in selection;
  const filter = erase
    ? or(eq(grants.requesterId, selection.userId), eq(grants.targetId, selection.userId))
    : inArray(grants.eventId, selection.events);
  const selected = tx
    .select({
      id: grants.id,
      eventId: grants.eventId,
      status: grants.status,
      revokedAt: grants.revokedAt,
      via: grants.via,
    })
    .from(grants)
    .where(filter)
    .orderBy(asc(grants.id))
    .for("update");
  const rows = await (erase ? selected : selected.limit(batchSize));
  for (let start = 0; start < rows.length; start += batchSize) {
    const batch = rows.slice(start, start + batchSize);
    const keep: string[] = [];
    const remove: string[] = [];
    for (const row of batch) {
      if (!erase && row.status === "accepted" && !row.revokedAt) keep.push(row.id);
      else remove.push(row.id);
    }
    await detach(tx, keep);
    if (remove.length) await tx.delete(grants).where(inArray(grants.id, remove));
  }
  await accumulate(tx, rows);
  return rows.length;
}

async function sweepPage({ db, events, clock }: Cleanup, page: string[]) {
  const ends = await publishedEnds(events, page);
  const candidates = [...ends].filter(
    ([, end]) => end + introductionRetention <= clock().getTime(),
  );
  if (!candidates.length) return 0;
  let total = 0;
  for (;;) {
    // 两次场次核验均在本地事务之外。改期或核验异常都留待下一轮。
    const current = await publishedEnds(
      events,
      candidates.map(([id]) => id),
    );
    const due = candidates
      .filter(
        ([id, end]) => current.get(id) === end && end + introductionRetention <= clock().getTime(),
      )
      .map(([id]) => id);
    if (!due.length) return total;
    const changed = await db.transaction((tx) => archiveGrants(tx, { events: due }));
    total += changed;
    if (changed < batchSize) return total;
  }
}

export async function expireIntroductions(runtime: Cleanup) {
  let cursor: string | undefined;
  let total = 0;
  for (;;) {
    const rows = await runtime.db
      .selectDistinct({ id: grants.eventId })
      .from(grants)
      .where(and(isNotNull(grants.eventId), cursor ? gt(grants.eventId, cursor) : undefined))
      .orderBy(asc(grants.eventId))
      .limit(gatePageSize);
    if (!rows.length) return total;
    const ids = rows.map((row) => row.id!);
    total += await sweepPage(runtime, ids);
    if (ids.length < gatePageSize) return total;
    cursor = ids.at(-1);
  }
}
