import { asc, eq } from "drizzle-orm";
import { activities } from "../db";
import { recordActivityChange } from "../service/updates";
import { moduleOf } from "../service/states";
import type { Transaction } from "../service/types";
import type { RecordRow } from "./records";

/** 撤下直接改源数据及公布快照，不依赖举报人保留账号。按固定顺序锁住同场板块，
 * 防止并发投稿、投票或公布把旧文案写回去。 */
export async function hideContent(tx: Transaction, report: RecordRow, now: Date) {
  const rows = await tx
    .select()
    .from(activities)
    .where(eq(activities.eventId, report.eventId))
    .orderBy(asc(activities.id))
    .for("update");
  for (const row of rows) {
    if (!moduleOf(row.kind).redact?.(row, report, rows)) continue;
    await tx
      .update(activities)
      .set({ state: row.state, config: row.config, version: row.version, updatedAt: now })
      .where(eq(activities.id, row.id));
    await recordActivityChange(tx, row);
  }
}
