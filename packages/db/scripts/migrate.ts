/** 对 DATABASE_URL 指向的库执行全部迁移：pnpm db:migrate */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { migrationUnits } from "../src/migrations";
import { SERVICE_ROLES } from "../src/roles";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("缺少 DATABASE_URL，例如 postgres://jiaoji:jiaoji@localhost:5432/jiaoji");
  process.exit(1);
}
const units = migrationUnits(SERVICE_ROLES.map(({ schema }) => schema));
const client = postgres(url, { max: 1 });
for (const unit of units) {
  await migrate(drizzle(client), unit);
  console.info(`迁移完成：${unit.name}`);
}
await client.end();
