import { createRequire } from "node:module";
import { databaseUrl, databases, databaseOf, logins, shared } from "./config.mjs";
import { runPreparation } from "./processes.mjs";

const postgres = createRequire(new URL("../../packages/db/package.json", import.meta.url))(
  "postgres",
);
const connect = (url) => postgres(url, { max: 1, onnotice: () => {} });

const migrateOne = (url) => runPreparation("packages/db", "scripts/migrate.ts", url);
const prepareRoles = (url) => runPreparation("packages/db", "scripts/roles.ts", url);

/** 合并专项只在本次明确指定的空库里跑。在迁移、创建账号及启动服务之前检查所有目标。 */
async function emptyLocalDatabases(pool) {
  const { localTargets, prepareEmptyTargets } = await import("./enrollment-upgrade-targets.mjs");
  const targets = localTargets(databases);
  if (process.env.E2E_MERGE === "1" && process.env.E2E_MERGE_UPGRADE !== "1") {
    const { checkRedis } = await import("./merge/redis.mjs");
    await checkRedis(shared.REDIS_URL);
  }
  const owner = pool(databaseUrl);
  const [prior] =
    await owner`SELECT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE starts_with(rolname,'jiaoji_')) AS found`;
  if (prior?.found !== false) throw new Error("合并专项需要无交集角色的专用新测试实例");
  const { drizzle } = createRequire(new URL("../../packages/db/package.json", import.meta.url))(
    "drizzle-orm/postgres-js",
  );
  await prepareEmptyTargets(targets, (url) => drizzle(pool(url)));
}

async function prepareDatabases(pool) {
  if (process.env.E2E_ENROLLMENT_UPGRADE === "1") {
    const { upgradeEnrollment } = await import("./enrollment-upgrade.mjs");
    await upgradeEnrollment({
      urls: databases,
      eventUrl: databaseOf("event"),
      rosterUrl: databaseOf("roster"),
      connect: pool,
      migrate: migrateOne,
    });
    for (const url of databases) prepareRoles(url);
    return;
  }
  const sql = pool(databaseUrl);
  for (const url of databases) {
    const name = new URL(url).pathname.slice(1);
    const [found] = await sql`select 1 from pg_database where datname = ${name}`;
    if (!found) await sql.unsafe(`CREATE DATABASE "${name}"`);
    migrateOne(url);
    prepareRoles(url);
  }
}

async function prepareLogins(sql) {
  for (const { role, username, password } of Object.values(logins)) {
    if (process.env.E2E_MERGE === "1") {
      await sql.unsafe(`CREATE ROLE ${username} LOGIN PASSWORD '${password}'`);
      await sql.unsafe(`GRANT ${role} TO ${username}`);
      continue;
    }
    await sql.unsafe(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${username}') THEN
        CREATE ROLE ${username} LOGIN;
      END IF;
    END $$`);
    await sql.unsafe(`ALTER ROLE ${username} LOGIN PASSWORD '${password}'`);
    await sql.unsafe(`GRANT ${role} TO ${username}`);
  }
}

export async function withDatabases(work) {
  const pools = new Map();
  const pool = (url) => {
    if (!pools.has(url)) pools.set(url, connect(url));
    return pools.get(url);
  };
  try {
    if (process.env.E2E_MERGE === "1" || process.env.E2E_MERGE_UPGRADE === "1") {
      if (process.env.E2E_MERGE_UPGRADE === "1" && databases.length !== 1)
        throw new Error("逐表升级只接受一个空库");
      await emptyLocalDatabases(pool);
    }
    if (process.env.E2E_MERGE_UPGRADE === "1") {
      const { verifyServiceUpgrade } = await import("./merge/upgrade.mjs");
      await verifyServiceUpgrade({
        url: databaseUrl,
        connect: pool,
        migrate: migrateOne,
        roles: prepareRoles,
      });
      console.info("联调通过");
      return;
    }
    await prepareDatabases(pool);
    for (const url of databases) pool(url);
    await prepareLogins(pool(databaseUrl));
    const sqlOf = (name) => pools.get(databaseOf(name));
    await work(sqlOf);
  } finally {
    await Promise.all([...pools.values()].map((pool) => pool.end()));
  }
}
