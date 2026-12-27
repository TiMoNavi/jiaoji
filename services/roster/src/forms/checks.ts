import type { Db } from "@jiaoji/db";
import { AppError } from "@jiaoji/server";
import { and, eq, gt, lte, or, sql } from "drizzle-orm";
import { registrationChecks as checks } from "../db";
import type { Transaction } from "../service/types";

export function discardExpiredChecks(db: Pick<Db, "delete">, eventId?: string, admitting = false) {
  return db.delete(checks).where(
    and(
      eventId ? eq(checks.eventId, eventId) : undefined,
      or(
        lte(checks.until, sql`statement_timestamp()`),
        // 新入场优先。即使其后立刻释放，正在复核身份的旧补正也必须重来。
        admitting && eventId ? eq(checks.token, checks.eventId) : undefined,
      ),
    ),
  );
}

/** 在本场名单事务里检查。已核验的批次中只要还有一批在入场，就不能改变必答条件。 */
export async function assertEditable(tx: Transaction, eventId: string) {
  await discardExpiredChecks(tx, eventId);
  const [held] = await tx
    .select({ eventId: checks.eventId })
    .from(checks)
    .where(and(eq(checks.eventId, eventId), gt(checks.until, sql`statement_timestamp()`)))
    .limit(1);
  if (held) throw new AppError("conflict", "本场正在核对报名，请稍后刷新重试");
}

// 编号等于本场编号的行仅供名单服务内部复核使用，不发给报名服务，也不接受外部释放。
// 先结束数据库事务，再向报名服务查身份。通过 xmin 区分同一场的两次复核。
const revision = sql<string>`xmin::text`;
export async function reserveCorrection(tx: Transaction, eventId: string) {
  await assertEditable(tx, eventId);
  const [marker] = await tx
    .insert(checks)
    .values({
      eventId,
      token: eventId,
      until: sql`clock_timestamp() + interval '60 seconds'`,
    })
    .returning({ revision });
  if (!marker) throw new AppError("unavailable", "暂时无法核对报名状态，请稍后重试");
  return marker.revision;
}

export function releaseCorrection(db: Pick<Db, "delete">, eventId: string, stamp: string) {
  return db
    .delete(checks)
    .where(and(eq(checks.eventId, eventId), eq(checks.token, eventId), eq(revision, stamp)))
    .returning({ valid: sql<boolean>`${checks.until} > clock_timestamp()` });
}

export async function consumeCorrection(tx: Transaction, eventId: string, stamp: string) {
  const [marker] = await releaseCorrection(tx, eventId, stamp);
  if (!marker?.valid) throw new AppError("conflict", "报名状态已变化，请重新读取答卷后再补正");
}
