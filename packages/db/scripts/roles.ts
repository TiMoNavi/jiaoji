/**
 * 给 DATABASE_URL 指向的库建立受限角色。迁移之后跑：pnpm --filter @jiaoji/db roles
 * 设了 DB_PASSWORD_<服务> 的，顺带建好登录账号 jiaoji_<服务>_app。
 */
import postgres from "postgres";
import { loginStatements, roleStatements } from "../src/roles";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("缺少 DATABASE_URL");
  process.exit(1);
}
const client = postgres(url, { max: 1 });
for (const statement of [...roleStatements, ...loginStatements(process.env)]) {
  await client.unsafe(statement);
}
await client.end();
console.info("角色权限已设置");
