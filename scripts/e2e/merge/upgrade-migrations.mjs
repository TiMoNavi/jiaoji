import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { rows, sql } from "../enrollment-upgrade-data.mjs";
import { loadMigrationUnits } from "../enrollment-upgrade.mjs";

const dbRequire = createRequire(new URL("../../../packages/db/package.json", import.meta.url));
const { readMigrationFiles } = dbRequire("drizzle-orm/migrator");

// 固定 00331532 最后一条，不能用 idx 推数量，history 的 idx 跳过了 9。
const legacyEnd = new Map([
  ["history", "0013_service_schemas"],
  ["shared", "0000_baseline"],
  ["activity", "0002_activity_feedback"],
  ["agent", "0001_runtime_agents"],
  ["assistant", "0000_assistants"],
  ["contact", "0006_contact_code_items"],
  ["event", "0012_retention_reminders"],
  ["file", "0002_profile_media"],
  ["identity", "0002_avatar_material"],
  ["match", "0002_journal"],
  ["material", "0000_baseline"],
  ["notify", "0000_inbox"],
  ["onboarding", "0000_majestic_black_tom"],
  ["profile", "0004_profile_first_step"],
  ["roster", "0007_roster_totals"],
  ["signup", "0002_decision_revision"],
]);
const mergeEnd = new Map([
  ["event", "0013_single_transaction"],
  ["roster", "0008_single_transaction"],
]);
const extensionTags = new Map([
  ["activity", ["0003_feedback_instances", "0004_draft_budgets"]],
  ["event", ["0014_activity_kind_format", "0015_widget_instances"]],
]);
const legacyDigest = "d9178077667833acae448ed1197b892a2ae3388328adbdfb130489b2fe422fe8";
const digest = (source) => createHash("sha256").update(source).digest("hex");

function boundaries(unit) {
  const { name, migrationsFolder } = unit;
  const migrations = readMigrationFiles(unit);
  const { entries } = JSON.parse(
    readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8"),
  );
  const legacy = entries.findIndex(({ tag }) => tag === legacyEnd.get(name)) + 1;
  const merged = legacy + Number(mergeEnd.has(name));
  if (legacyEnd.has(name)) {
    assert.ok(legacy, "缺少合并前的最后一次迁移 " + name);
    assert.equal(
      unit.migrationsTable,
      name === "history" ? undefined : "__migrations_" + name,
      "合并前的迁移记录表名变动 " + name,
    );
  }
  if (mergeEnd.has(name)) {
    assert.equal(entries[legacy]?.tag, mergeEnd.get(name), "合并迁移被移位 " + name);
  }
  const tags = extensionTags.get(name) ?? [];
  tags.forEach((tag, index) => {
    assert.equal(entries[merged + index]?.tag, tag, "扩展迁移缺失或被移位 " + name);
  });
  const extended = merged + tags.length;
  entries.forEach((entry, index) => {
    assert.ok(index === 0 || entry.when > entries[index - 1].when, "迁移时间没有递增 " + name);
  });
  // 仅历史基线按 Git 的 LF 核对，实际写入的 hash 仍按 Drizzle 读取的原文件逐条验。
  const prefix = entries.slice(0, legacy).map((entry, index) => {
    const source = migrations[index].sql.join("--> statement-breakpoint").replaceAll("\r\n", "\n");
    return [entry, digest(source)];
  });
  return { unit, migrations, legacy, merged, extended, latest: migrations.length, prefix };
}

export async function upgradePlan() {
  const plan = (await loadMigrationUnits()).map(boundaries);
  const source = plan.filter(({ legacy }) => legacy).map(({ unit, prefix }) => [unit.name, prefix]);
  assert.ok(
    digest(JSON.stringify(source)) === legacyDigest,
    "00331532 的迁移单元、记录或 SQL 有改动",
  );
  return plan;
}

export async function installThrough(db, plan, stage) {
  const previous = { merged: "legacy", extended: "merged" }[stage];
  for (const entry of plan) {
    const { unit, migrations } = entry;
    if (!entry[stage] || (previous && entry[previous] === entry[stage])) continue;
    await db.dialect.migrate(migrations.slice(0, entry[stage]), db.session, unit);
  }
  await verifyJournals(db, plan, stage);
}

export async function verifyJournals(db, plan, stage) {
  for (const entry of plan) {
    const { unit, migrations } = entry;
    if (!entry[stage]) continue;
    const name = unit.migrationsTable ?? "__drizzle_migrations";
    const history = await rows(
      db,
      sql`
      SELECT id, hash, created_at::text AS stamp FROM drizzle.${sql.identifier(name)} ORDER BY id
    `,
    );
    const valid =
      history.length === entry[stage] &&
      history.every(
        ({ id, hash, stamp }, index) =>
          id === index + 1 &&
          hash === migrations[index].hash &&
          stamp === String(migrations[index].folderMillis),
      );
    assert.ok(valid, "迁移顺序、时间或摘要不一致 " + stage + " " + unit.name);
  }
}
