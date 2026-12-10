/**
 * 测试用的内存 Postgres（PGlite，带 pgvector 和 citext），已执行全部迁移。
 * 不需要 Docker；用法：const { db, pg } = await createTestDb();
 */
import { PGlite } from "@electric-sql/pglite";
import { citext } from "@electric-sql/pglite/contrib/citext";
import { vector } from "@electric-sql/pglite/vector";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "./schema/index";

export const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations", import.meta.url));

export async function createTestDb() {
  const pg = new PGlite({ extensions: { vector, citext } });
  const db = drizzle(pg, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  return { pg, db };
}
