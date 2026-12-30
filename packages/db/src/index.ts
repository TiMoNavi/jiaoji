/**
 * @jiaoji/db：连接数据库，以及各服务共用的部分（事件发件箱、去重表、枚举、角色、迁移）。
 * 业务表在各服务的 `services/<名字>/src/db.ts`，迁移在 `services/<名字>/migrations/`。
 */
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

export * from "./shared";

export function createDb(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("缺少 DATABASE_URL");
  const client = postgres(url, { max: 10 });
  return { db: drizzle(client), client };
}

export type Db = ReturnType<typeof createDb>["db"];

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** 同组的报名、审批、名单和板块先锁场次，再取行锁。统一大小写以匹配 PostgreSQL 的 UUID 格式。 */
export async function lockEvent(tx: Transaction, eventId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${eventId.toLowerCase()}))`);
}
