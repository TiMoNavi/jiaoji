import type { Db } from "@jiaoji/db";
import { ROSTER_METHODS } from "@jiaoji/schema";
import { eq, sql } from "drizzle-orm";
import { entries, rosters } from "../db";

// 同一条查询里核对开关和有效行，避免读到导入过程中的不同快照。
// 学号和码须在同一行，不从数据库取出个人信息或凭据本身。
export async function enrollment(db: Pick<Db, "select">, eventId: string) {
  const [config] = await db
    .select({
      methods: rosters.methods,
      admits: rosters.admits,
      phone: sql<boolean>`bool_or(nullif(${entries.phoneDigest}, '') IS NOT NULL)`,
      email: sql<boolean>`bool_or(nullif(${entries.emailDigest}, '') IS NOT NULL)`,
      student: sql<boolean>`bool_or(nullif(${entries.studentId}, '') IS NOT NULL)`,
      student_code: sql<boolean>`bool_or(nullif(${entries.studentId}, '') IS NOT NULL AND nullif(${entries.codeDigest}, '') IS NOT NULL)`,
      link: sql<boolean>`bool_or(nullif(${entries.linkDigest}, '') IS NOT NULL)`,
    })
    .from(rosters)
    .leftJoin(entries, eq(entries.eventId, rosters.eventId))
    .where(eq(rosters.eventId, eventId))
    .groupBy(rosters.eventId);
  if (!config) return { configured: false, admits: true, ready: false };
  const ready = ROSTER_METHODS.some((method) => config.methods.includes(method) && config[method]);
  return { configured: true, admits: config.admits, ready };
}
