import { createRequire } from "node:module";
import { databaseUrl, databases, databaseOf, logins } from "./config.mjs";
import { runPreparation } from "./processes.mjs";

const postgres = createRequire(new URL("../../packages/db/package.json", import.meta.url))(
  "postgres",
);
const connect = (url) => postgres(url, { max: 1, onnotice: () => {} });

async function migrate(sql) {
  for (const url of databases) {
    const name = new URL(url).pathname.slice(1);
    const [found] = await sql`select 1 from pg_database where datname = ${name}`;
    if (!found) await sql.unsafe(`CREATE DATABASE "${name}"`);
    runPreparation("packages/db", "scripts/migrate.ts", url);
    runPreparation("packages/db", "scripts/roles.ts", url);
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
  const sql = connect(databaseUrl);
  const pools = new Map([[databaseUrl, sql]]);
  try {
    await migrate(sql);
    for (const url of databases) {
      if (!pools.has(url)) pools.set(url, connect(url));
    }
    await prepareLogins(sql);
    const sqlOf = (name) => pools.get(databaseOf(name));
    await work(sqlOf);
  } finally {
    await Promise.all([...pools.values()].map((pool) => pool.end()));
  }
}
