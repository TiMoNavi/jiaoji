import type { Db } from "@jiaoji/db";
import { AppError } from "@jiaoji/server";
import { and, eq, gt, lte, sql } from "drizzle-orm";
import { registrationChecks as checks } from "../db";
import type { Transaction } from "../service/types";

export function discardExpiredChecks(db: Pick<Db, "delete">, eventId?: string) {
  return db
    .delete(checks)
    .where(
      and(
        eventId ? eq(checks.eventId, eventId) : undefined,
        lte(checks.until, sql`statement_timestamp()`),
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
  if (held) throw new AppError("conflict", "有人正在提交报名，请稍后再保存报名题");
}
