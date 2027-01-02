import { type Db, outbox } from "@jiaoji/db";
import { outboxMessage, type RetentionPage, type RetentionPageRequest } from "@jiaoji/schema";
import { and, eq, gt, lt, or, sql } from "drizzle-orm";
import { events } from "../db";
import type { EventRuntime } from "../service/runtime";
import { reminderAt, retentionTime, windowsAt } from "./window";

const endText = sql<string>`${events.info}->>'ends_at'`;
const endInstant = sql`(${endText})::timestamptz`;
const published = eq(events.status, "published");
const iso = (time: number) => new Date(time).toISOString();

export async function retentionDue(
  runtime: Pick<EventRuntime, "db" | "clock">,
  { cursor, limit }: RetentionPageRequest,
): Promise<RetentionPage> {
  const cutoff = iso(runtime.clock().getTime() - retentionTime);
  const rows = await runtime.db
    .select({ event_id: events.id, ends_at: endText })
    .from(events)
    .where(
      and(
        published,
        cursor ? gt(events.id, cursor) : undefined,
        sql`${endInstant}<=${cutoff}::timestamptz`,
      ),
    )
    .orderBy(events.id)
    .limit(limit + 1);
  const items = rows
    .slice(0, limit)
    .map((row) => ({ event_id: row.event_id, ends_at: new Date(row.ends_at).toISOString() }));
  return { items, next_cursor: rows.length > limit ? items[limit - 1]!.event_id : null };
}

function pending(now: Date) {
  const windows = windowsAt(now).map((window) =>
    and(
      lt(events.reminderStage, window.stage),
      sql`${endInstant}>${iso(window.after)}::timestamptz`,
      sql`${endInstant}<=${iso(window.through)}::timestamptz`,
    ),
  );
  return and(published, or(...windows));
}

/** 在同一个事务内锁定到点的活动、更新进度、写出站通知。管理者身份由通知服务在投递时重新核对。 */
export function sendRetentionReminders(db: Db, clock = () => new Date()) {
  return db.transaction(async (tx) => {
    const now = clock();
    const rows = await tx
      .select({ id: events.id, endsAt: endText, version: events.retentionRevision })
      .from(events)
      .where(pending(now))
      .orderBy(events.id)
      .limit(25)
      .for("update", { skipLocked: true });
    for (const row of rows) {
      const window = reminderAt(row.endsAt, now);
      if (!window) throw new Error("活动结束时间与提醒时段不一致");
      await tx.update(events).set({ reminderStage: window.stage }).where(eq(events.id, row.id));
      await tx.insert(outbox).values(
        outboxMessage("notification.requested", row.id, {
          event_id: row.id,
          target_id: row.id,
          version: row.version,
          kind: window.kind,
          recipient_ids: "managers",
          occurred_at: now.toISOString(),
        }),
      );
    }
    return rows.length;
  });
}
