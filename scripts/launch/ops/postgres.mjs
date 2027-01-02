import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { promisify } from "node:util";
import { attempt, integer, loopback, requireThat, setting } from "./local.mjs";

const postgres = createRequire(new URL("../../../packages/db/package.json", import.meta.url))(
  "postgres",
);
const execute = promisify(execFile);

function connection(name) {
  const url = loopback(setting(name), ["postgres:", "postgresql:"]);
  const database = url.pathname.slice(1);
  requireThat(
    url.username &&
      /^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(database) &&
      !/^(postgres|template[01]|logto)$/i.test(database),
    "请指定专用业务库和数据库用户。",
  );
  return {
    database,
    host: url.hostname,
    port: integer(url.port, 65535),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
  };
}

async function query(target, work) {
  const database = postgres({
    ...target,
    password: () => target.password,
    ssl: false,
    max: 1,
    connect_timeout: 5,
    connection: { statement_timeout: 60_000, application_name: "jiaoji-ops" },
    onnotice: () => {},
  });
  try {
    return await attempt("数据库连接或核对失败，请检查本机端口、权限、扩展和表结构。", () =>
      work(database),
    );
  } finally {
    await database.end({ timeout: 5 });
  }
}

function pgEnvironment(target) {
  const env = {
    PGHOST: target.host,
    PGPORT: String(target.port),
    PGUSER: target.user,
    PGPASSWORD: target.password,
    PGDATABASE: target.database,
    PGCONNECT_TIMEOUT: "5",
    PGSSLMODE: "disable",
  };
  for (const name of ["PATH", "SYSTEMROOT", "TEMP", "TMP", "LANG"]) {
    if (process.env[name]) env[name] = process.env[name];
  }
  return env;
}

async function runPostgres(target, tool, args) {
  const program = process.env["OPS_" + tool.toUpperCase()] ?? tool;
  const options = { env: pgEnvironment(target), timeout: 600_000, windowsHide: true };
  await attempt(tool + " 失败，请核对工具路径、版本、凭据、角色与可用空间。", () =>
    execute(program, ["--no-password", ...args], options),
  );
}

// 空表、函数、序列、其他连接也要拒绝。只容许新库预装项目使用的扩展。
async function assertEmpty(sql, database) {
  const [state] = await sql`
    SELECT current_database() = ${database} AND NOT EXISTS (
      SELECT FROM pg_namespace WHERE nspname NOT IN ('public','information_schema') AND nspname !~ '^pg_'
      UNION ALL SELECT FROM pg_extension WHERE extname NOT IN ('vector','citext','plpgsql')
      UNION ALL SELECT FROM pg_depend d
        WHERE d.refclassid = 'pg_namespace'::regclass AND d.refobjid = 'public'::regnamespace
          AND d.classid <> 'pg_extension'::regclass AND NOT EXISTS (
            SELECT FROM pg_depend e WHERE e.classid = d.classid AND e.objid = d.objid AND e.deptype = 'e'
          )
      UNION ALL SELECT FROM pg_largeobject_metadata
      UNION ALL SELECT FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()
        AND (backend_type IS NULL OR backend_type = 'client backend')
    ) AS empty`;
  requireThat(state.empty, "恢复只允许独占的新空库，请另建一个库。");
}

async function relationDigest(tx, { name, kind }) {
  const hash = createHash("sha256");
  let rows = 0;
  const statement =
    kind === "S"
      ? tx`SELECT json_build_array(last_value,is_called)::text AS data FROM ${tx(name)}`
      : tx`SELECT to_jsonb(t)::text COLLATE "C" AS data FROM ONLY ${tx(name)} t ORDER BY 1`;
  await statement.cursor(32, (batch) => {
    for (const { data } of batch) {
      hash.update(data).update("\n");
      rows++;
    }
  });
  return { name, kind, rows, digest: hash.digest("hex") };
}

async function relations(tx) {
  const tables = await tx`
    SELECT (n.nspname || '.' || c.relname) COLLATE "C" AS name, c.relkind AS kind
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p', 'S') AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
    ORDER BY 1`;
  requireThat(tables.length, "业务库没有表，请核对来源。");
  for (const { name } of tables) {
    requireThat(/^[\w-]+\.[\w-]+$/.test(name), "存在不支持的表名，请先核对来源。");
  }
  return tables;
}

async function verifyReferences(tx, tables, keys) {
  const checks = {
    "event.event_post_images": tx`SELECT storage_key AS key FROM event.event_post_images`,
    "event.events": tx`SELECT 'posters/' || id || '/' || (settings->>'poster_id') AS key
        FROM event.events WHERE settings->>'poster_id' IS NOT NULL`,
    "file.files": tx`SELECT storage_key AS key FROM file.files WHERE status IN ('checked','ready')`,
    "material.materials": tx`SELECT storage_key AS key FROM material.materials
        WHERE storage_key IS NOT NULL AND status IN ('ready','scanning','parsing')`,
    "material.media": tx`SELECT jsonb_array_elements_text(variants->'keys') AS key FROM material.media`,
    "material.link_snapshots": tx`SELECT markdown_key AS key FROM material.link_snapshots
        WHERE markdown_key IS NOT NULL`,
  };
  const core = [
    "identity.users",
    "signup.event_members",
    "activity.activities",
    "profile.publications",
    ...Object.keys(checks),
  ];
  const present = new Set(tables.map((table) => table.name));
  requireThat(
    core.every((name) => present.has(name)),
    "业务库缺表，请核对库名、迁移与备份账号权限。",
  );
  const required = new Set();
  for (const { name } of tables) {
    if (!checks[name]) continue;
    for (const { key } of await checks[name]) {
      requireThat(keys.has(key), "库中引用的文件不在私有桶内，请检查来源或稍后重试。");
      required.add(key);
    }
  }
  return required.size;
}

async function inspect(target, keys, dumpFile) {
  return query(target, (sql) =>
    sql.begin("isolation level repeatable read", async (tx) => {
      await tx`SET TRANSACTION READ ONLY`;
      await tx`SET LOCAL TIME ZONE 'UTC'`;
      await tx`SET LOCAL bytea_output = 'hex'`;
      await tx`SET LOCAL row_security = off`;
      const tables = await relations(tx);
      const references = await verifyReferences(tx, tables, keys);
      const results = [];
      for (const table of tables) results.push(await relationDigest(tx, table));
      if (dumpFile) await dump(tx, target, dumpFile, results);
      return { references, results };
    }),
  );
}

async function dump(tx, target, path, results) {
  // pg_dump 与逐表核验共享同一个快照。序列不受快照隔离，再单独核对一次。
  const [{ snapshot }] = await tx`SELECT pg_export_snapshot() AS snapshot`;
  await runPostgres(target, "pg_dump", [
    "--format=custom",
    "--file",
    path,
    "--snapshot",
    snapshot,
    "--lock-wait-timeout=10s",
  ]);
  for (const result of results) {
    if (result.kind !== "S") continue;
    const current = await relationDigest(tx, result);
    requireThat(result.digest === current.digest, "序列正在变化，请避开写入重试。");
  }
}

export async function dumpDatabase(path, keys) {
  const source = connection("OPS_DATABASE_URL");
  const content = await inspect(source, keys, path);
  return { source: source.database, content };
}

export async function restoreDatabase(path, keys, { source, content }) {
  const target = connection("OPS_RESTORE_DATABASE_URL");
  requireThat(target.database !== source, "恢复库名必须与原库不同。");
  await query(target, (sql) => assertEmpty(sql, target.database));
  await runPostgres(target, "pg_restore", [
    "--exit-on-error",
    "--single-transaction",
    "--no-owner",
    "--dbname",
    target.database,
    path,
  ]);
  const restored = await inspect(target, keys);
  requireThat(
    JSON.stringify(restored) === JSON.stringify(content),
    "恢复后的数据库内容不一致，请保留现场。",
  );
}
