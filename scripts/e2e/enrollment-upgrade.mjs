/**
 * E2E_ENROLLMENT_UPGRADE=1 的独立空库升级检查。升级和幂等复跑仍走 E2E 原有迁移入口。
 * 正常新库不会加载本模块。这里不创建登录角色，不清理或覆盖已有数据库。
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { localTargets, prepareEmptyTargets } from "./enrollment-upgrade-targets.mjs";
import {
  rows,
  sql,
  seedLegacy,
  verifyLegacy,
  verifyNewOptions,
} from "./enrollment-upgrade-data.mjs";

const dbRequire = createRequire(new URL("../../packages/db/package.json", import.meta.url));
const { readMigrationFiles } = dbRequire("drizzle-orm/migrator");
const { drizzle } = dbRequire("drizzle-orm/postgres-js");
const { tsImport } = dbRequire("tsx/esm/api");

export async function loadMigrationUnits() {
  const { migrationUnits } = await tsImport("../../packages/db/src/migrations.ts", import.meta.url);
  return migrationUnits();
}

const boundaries = new Map([
  ["event", ["0006_issued_invite_codes", "0007_roster_only"]],
  ["roster", ["0000_nifty_moonstone", "0001_roster_admits"]],
]);

function legacyCount(unit, migrations) {
  const boundary = boundaries.get(unit.name);
  if (!boundary) return migrations.length;
  const path = join(unit.migrationsFolder, "meta", "_journal.json");
  const { entries } = JSON.parse(readFileSync(path, "utf8"));
  const [before, after] = boundary;
  const count = entries.findIndex((entry) => entry.tag === before) + 1;
  assert.ok(
    count > 0 && entries[count]?.tag === after,
    "缺少进场方式迁移或迁移顺序有误 " + unit.name,
  );
  assert.ok(entries[count].when > entries[count - 1].when, "升级迁移时间必须晚于旧版");
  return count;
}

export function legacyPlan(units) {
  const plan = units.map((unit) => {
    const migrations = readMigrationFiles(unit);
    const count = legacyCount(unit, migrations);
    return { unit, migrations, count };
  });
  for (const name of boundaries.keys()) {
    assert.ok(
      plan.some(({ unit }) => unit.name === name),
      "缺少迁移单元 " + name,
    );
  }
  return plan;
}

// Drizzle 的普通 migrate() 固定跑到最新版。此处沿用同一个迁移器，只在内存里截取旧版文件。
// 表、迁移记录和校验值由 Drizzle 自己创建，绝不改写 journal 或数据库中的迁移记录。
async function installLegacy(db, plan) {
  for (const { unit, migrations, count } of plan) {
    await db.dialect.migrate(migrations.slice(0, count), db.session, unit);
  }
}

async function verifyHistory(db, plan, legacy = false) {
  for (const { unit, migrations, count } of plan) {
    if (!boundaries.has(unit.name)) continue;
    const table = sql.identifier(unit.migrationsTable);
    const history = await rows(
      db,
      sql`
      SELECT hash, created_at::text AS stamp FROM drizzle.${table} ORDER BY created_at
    `,
    );
    const expected = legacy ? migrations.slice(0, count) : migrations;
    assert.deepEqual(
      history,
      expected.map(({ hash, folderMillis }) => ({ hash, stamp: String(folderMillis) })),
      "迁移记录缺失或重复 " + unit.name,
    );
  }
}

export async function rehearseEnrollment({ event, roster, plan, migrate }) {
  const databases = { event, roster };
  const targets = new Set([event, roster]);
  for (const db of targets) {
    await installLegacy(db, plan);
    await verifyHistory(db, plan, true);
  }
  const baseline = await seedLegacy(databases);
  await migrate();
  for (const db of targets) await verifyHistory(db, plan);
  const expected = await verifyNewOptions(databases, baseline);
  await migrate();
  for (const db of targets) await verifyHistory(db, plan);
  assert.deepEqual(await verifyLegacy(databases, baseline), expected, "再次迁移改变了已保存的数据");
}

export async function upgradeEnrollment({ urls, eventUrl, rosterUrl, connect, migrate }) {
  const targets = localTargets(urls);
  if (!urls.includes(eventUrl) || !urls.includes(rosterUrl))
    throw new Error("进场升级缺少指定服务的库");
  const plan = legacyPlan(await loadMigrationUnits());
  const connections = new Map();
  function database(url) {
    if (!connections.has(url)) connections.set(url, drizzle(connect(url)));
    return connections.get(url);
  }
  await prepareEmptyTargets(targets, database);
  const legacyUrls = new Set([eventUrl, rosterUrl]);
  await rehearseEnrollment({
    event: database(eventUrl),
    roster: database(rosterUrl),
    plan,
    migrate: () => {
      for (const url of legacyUrls) migrate(url);
    },
  });
  for (const url of urls) {
    if (!legacyUrls.has(url)) migrate(url);
  }
  console.info("旧库升级通过，原活动、邀请码、名单和认领状态保留，直通默认值、约束及重复迁移通过");
}
