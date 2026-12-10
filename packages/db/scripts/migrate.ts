/** 对 DATABASE_URL 指向的库执行全部迁移：pnpm db:migrate */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("缺少 DATABASE_URL，例如 postgres://jiaoji:jiaoji@localhost:5432/jiaoji");
  process.exit(1);
}
const client = postgres(url, { max: 1 });
await migrate(drizzle(client), {
  migrationsFolder: fileURLToPath(new URL("../migrations", import.meta.url)),
});
await client.end();
console.info("迁移完成");
