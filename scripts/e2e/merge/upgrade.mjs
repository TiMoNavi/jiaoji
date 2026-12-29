/** E2E_MERGE_UPGRADE=1 只使用本轮独占的本机空库。连接交回原联调入口统一关闭。 */
import { AssertionError } from "node:assert";
import { createRequire } from "node:module";
import { localTargets, assertEmptyDatabase } from "../enrollment-upgrade-targets.mjs";
import { seedBeforeMerge, verifyRecovery } from "./upgrade-data.mjs";
import { installThrough, upgradePlan, verifyJournals } from "./upgrade-migrations.mjs";
import { compareTables, snapshot } from "./upgrade-snapshot.mjs";

const dbRequire = createRequire(new URL("../../../packages/db/package.json", import.meta.url));
const { drizzle } = dbRequire("drizzle-orm/postgres-js");

async function latestSnapshot(db, plan, migrate, roles) {
  await migrate();
  await roles();
  await verifyJournals(db, plan, "latest");
  return snapshot(db);
}

export async function rehearseServiceUpgrade({ db, migrate, roles }) {
  const plan = await upgradePlan();
  await installThrough(db, plan, "legacy");
  await seedBeforeMerge(db);
  const before = await snapshot(db);
  const latest = () => latestSnapshot(db, plan, migrate, roles);
  const laterChanges = plan.some((unit) => unit.latest > unit.merged);
  // 以后新增功能可能有意改列。保留合并节点作对照，再用正式入口做到最新。
  if (laterChanges) await installThrough(db, plan, "merged");
  const merged = laterChanges ? await snapshot(db) : await latest();
  const tables = compareTables(before, merged, true);
  await verifyRecovery(db);
  if (laterChanges) {
    await installThrough(db, plan, "merged");
    compareTables(merged, await snapshot(db));
  }
  const current = laterChanges ? await latest() : merged;
  compareTables(current, await latest());
  const count = (stage) => plan.reduce((total, unit) => total + unit[stage], 0);
  return { tables, legacy: count("legacy"), merged: count("merged"), latest: count("latest") };
}

function report({ tables, legacy, merged, latest }) {
  console.info(
    `00331532 至合并节点再到当前，迁移记录 ${legacy} → ${merged} → ${latest}，时间和摘要一致`,
  );
  for (const { name, before, after, columns } of tables) {
    if (after === null) console.info(`${name} 旧占位 ${before} 行 → 表已移除`);
    else console.info(`${name} ${before} → ${after} 行，${columns} 个持久列逐行一致`);
  }
  const retained = tables.filter(({ after }) => after !== null);
  const total = (field) => retained.reduce((sum, table) => sum + table[field], 0);
  console.info(
    `旧库 ${tables.length} 张表，保留 ${retained.length} 张表，共 ${total("after")} 行、${total("columns")} 列`,
  );
  console.info("旧占位表和活动临时列已移除，未完成的名单回执仅保留原申请人，重复迁移后数据一致");
}

export async function verifyServiceUpgrade({ url, connect, migrate, roles }) {
  const [target] = localTargets([url]);
  let phase = "检查独占的本机新空库";
  try {
    const db = drizzle(connect(target.url));
    await assertEmptyDatabase(db, target.name);
    phase = "核对合并升级";
    report(
      await rehearseServiceUpgrade({ db, migrate: () => migrate(url), roles: () => roles(url) }),
    );
  } catch (error) {
    // Drizzle 的原始错误带整段 SQL 和参数，失败也不能将数据库值写进联调日志。
    if (error instanceof AssertionError) throw new Error(error.message.split("\n")[0]);
    const code = error.cause?.code ?? error.code;
    throw new Error(phase + "失败" + (/^[0-9A-Z]{5}$/.test(code) ? " " + code : ""));
  }
}
