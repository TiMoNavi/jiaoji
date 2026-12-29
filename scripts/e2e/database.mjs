import { createRequire } from "node:module";
import { databaseUrl, databases, databaseOf, logins } from "./config.mjs";
import { runPreparation } from "./processes.mjs";

const postgres = createRequire(new URL("../../packages/db/package.json", import.meta.url))(
  "postgres",
);
const connect = (url) => postgres(url, { max: 1, onnotice: () => {} });

const migrateOne = (url) => runPreparation("packages/db", "scripts/migrate.ts", url);
const prepareRoles = (url) => runPreparation("packages/db", "scripts/roles.ts", url);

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
