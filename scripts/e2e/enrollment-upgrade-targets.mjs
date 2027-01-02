import assert from "node:assert/strict";
import { rows, sql } from "./enrollment-upgrade-data.mjs";

const loopback = new Set(["127.0.0.1", "localhost", "[::1]"]);

function validateTarget(value) {
  let target;
  try {
    target = new URL(value);
  } catch {
    throw new Error("升级联调需要有效的本机 Postgres 测试地址");
  }
  const name = target.pathname.slice(1);
  const local =
    loopback.has(target.hostname) && ["postgres:", "postgresql:"].includes(target.protocol);
  if (!local || target.search || target.hash || !target.port) {
    throw new Error("升级联调只接受明确指定本机回环端口且不带额外参数的 Postgres 地址");
  }
  if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(name) || !name.includes("e2e")) {
    throw new Error("升级联调库名须含 e2e，仅用字母、数字和下划线，长度至多 63 字节");
  }
  return { url: value, name, host: target.host };
}

export function localTargets(urls) {
  const targets = urls.map(validateTarget);
  const [primary, ...others] = targets;
  assert.ok(primary, "升级联调至少指定一个空测试库");
  const names = new Set([primary.name]);
  for (const { name, host } of others) {
    if (host !== primary.host || !name.startsWith(primary.name + "_") || names.has(name)) {
      throw new Error("升级联调只允许本轮同一实例的独立分库");
    }
    names.add(name);
  }
  return targets;
}

async function permissions(db) {
  const [current] = await rows(
    db,
    sql`
    SELECT current_database() AS name,
      current_setting('transaction_read_only') = 'off'
        AND has_database_privilege(current_database(), 'CREATE') AS can_migrate,
      rolsuper OR rolcreaterole AS can_prepare_roles,
      rolsuper OR rolcreatedb AS can_create_databases
    FROM pg_catalog.pg_roles WHERE rolname = current_user
  `,
  );
  if (!current?.can_migrate || !current.can_prepare_roles) {
    throw new Error("测试账号缺少建表或准备联调角色的权限，请检查独立联调实例");
  }
  return current;
}

// 连空表、序列和函数也算已有数据。允许 public 中预装的 citext、vector 等扩展。
async function occupied(db) {
  const [result] = await rows(
    db,
    sql`
    SELECT EXISTS (
      SELECT 1 FROM pg_catalog.pg_namespace
      WHERE nspname NOT IN ('public', 'information_schema') AND nspname !~ '^pg_'
      UNION ALL
      SELECT 1 FROM pg_catalog.pg_depend d
      WHERE d.refclassid = 'pg_namespace'::regclass AND d.refobjid = 'public'::regnamespace
        AND NOT EXISTS (
          SELECT 1 FROM pg_catalog.pg_extension e
          WHERE d.classid = 'pg_extension'::regclass AND d.objid = e.oid
            AND e.extname IN ('vector', 'citext')
        )
        AND NOT EXISTS (
          SELECT 1 FROM pg_catalog.pg_depend extension
          WHERE extension.classid = d.classid AND extension.objid = d.objid
            AND extension.deptype = 'e'
        )
      UNION ALL
      SELECT 1 FROM pg_catalog.pg_largeobject_metadata
      UNION ALL
      SELECT 1 FROM pg_catalog.pg_stat_activity
      WHERE datname = current_database() AND pid <> pg_backend_pid()
        AND (backend_type IS NULL OR backend_type = 'client backend')
    ) AS occupied
  `,
  );
  return result?.occupied !== false;
}

export async function assertEmptyDatabase(db, name) {
  const current = await permissions(db);
  if (current.name !== name) throw new Error("实际连接的测试库与预期不符，停止升级");
  if (await occupied(db)) {
    throw new Error("升级联调只允许独占的新空库，请为本轮准备新的独立测试库");
  }
  return current;
}

export async function prepareEmptyTargets(targets, database) {
  const [primary, ...others] = targets;
  const root = database(primary.url);
  const permission = await assertEmptyDatabase(root, primary.name);
  const missing = [];
  // 先检查全部已存在的库，再做任何写入。不得因重跑而重用或清理旧库。
  for (const target of others) {
    const found = await rows(
      root,
      sql`SELECT 1 FROM pg_catalog.pg_database WHERE datname = ${target.name}`,
    );
    if (found.length) await assertEmptyDatabase(database(target.url), target.name);
    else missing.push(target);
  }
  if (missing.length && !permission.can_create_databases)
    throw new Error("测试账号没有创建联调分库的权限");
  for (const { name, url } of missing) {
    await root.execute(sql`CREATE DATABASE ${sql.identifier(name)}`);
    await assertEmptyDatabase(database(url), name);
  }
}
