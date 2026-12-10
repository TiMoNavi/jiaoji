/**
 * @jiaoji/db：Drizzle schema、迁移和连接。
 * 基线由 00 建立；各任务在 migrations/ 中按顺序追加增量迁移（pnpm db:generate）。
 */
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema/index";

export { schema };
export * from "./schema/index";

export const MIGRATIONS_FOLDER = new URL("../migrations", import.meta.url).pathname;

export function createDb(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("缺少 DATABASE_URL");
  const client = postgres(url, { max: 10 });
  return { db: drizzle(client, { schema }), client };
}

export type Db = ReturnType<typeof createDb>["db"];
