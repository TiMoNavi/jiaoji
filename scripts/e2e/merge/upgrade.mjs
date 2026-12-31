/** E2E_MERGE_UPGRADE=1 只使用本轮独占的本机空库。连接交回原联调入口统一关闭。 */
import { AssertionError } from "node:assert";
import { createRequire } from "node:module";
import { localTargets, assertEmptyDatabase } from "../enrollment-upgrade-targets.mjs";
import { seedBeforeMerge, verifyRecovery } from "./upgrade-data.mjs";
import {
  installThrough,
  upgradePlan,
  upgradeStages,
  verifyJournals,
} from "./upgrade-migrations.mjs";
import {
  compareAdmissionHistory,
  compareDecisions,
  compareExisting,
  compareExtension,
  compareQueue,
  compareTables,
  snapshot,
} from "./upgrade-snapshot.mjs";
import {
  checkUpgradeBehavior,
  seedAdmissionHistory,
  seedQueue,
  seedTemplates,
} from "./upgrade-queue.mjs";

const dbRequire = createRequire(new URL("../../../packages/db/package.json", import.meta.url));
const { drizzle } = dbRequire("drizzle-orm/postgres-js");

async function latestSnapshot(db, plan, migrate, roles) {
  await migrate();
  await roles();
  await verifyJournals(db, plan, "latest");
  return snapshot(db);
}

async function checkpoint(db, plan, stage) {
  await installThrough(db, plan, stage);
  const tables = await snapshot(db);
  await installThrough(db, plan, stage);
  compareTables(tables, await snapshot(db));
  return tables;
}

export async function rehearseServiceUpgrade({ db, migrate, roles, plan }) {
  plan ??= await upgradePlan();
  await installThrough(db, plan, "legacy");
  await seedBeforeMerge(db);
  const before = await snapshot(db);
  const merged = await checkpoint(db, plan, "merged");
  const tables = compareTables(before, merged, true);
  await verifyRecovery(db);
  const extended = await checkpoint(db, plan, "extended");
  const extensionTables = compareExtension(merged, extended);
  await seedTemplates(db);
  const existing = await snapshot(db);
  const queueTables = compareQueue(existing, await checkpoint(db, plan, "queued"));
  await seedQueue(db);
  const pending = await snapshot(db);
  const decisionTables = compareDecisions(pending, await checkpoint(db, plan, "revised"));
  await seedAdmissionHistory(db);
  const historical = await snapshot(db);
  // 第 78 条仍是最新版时，由正式入口执行。后续版本另验新迁移第一次运行是否保留旧值。
  const latest = () => latestSnapshot(db, plan, migrate, roles);
  const laterChanges = plan.some((unit) => unit.latest > unit.admissions);
  const admissions = laterChanges ? await checkpoint(db, plan, "admissions") : await latest();
  const admissionTables = compareAdmissionHistory(historical, admissions);
  const current = laterChanges ? await latest() : admissions;
  if (laterChanges) compareExisting(admissions, current);
  await checkUpgradeBehavior(db);
  compareTables(current, await snapshot(db));
  compareTables(current, await latest());
  const count = (stage) => plan.reduce((total, unit) => total + unit[stage], 0);
  return {
    tables,
    extensionTables,
    queueTables,
    decisionTables,
    admissionTables,
    ...Object.fromEntries(upgradeStages.map((stage) => [stage, count(stage)])),
  };
}

function report(result) {
  const {
    tables,
    extensionTables,
    queueTables,
    decisionTables,
    admissionTables,
    merged,
    extended,
  } = result;
  const stages = [...new Set(upgradeStages.map((stage) => result[stage]))].join(" → ");
  console.info(`00331532 至合并节点再到当前，迁移记录 ${stages}，时间和摘要一致`);
  for (const { name, before, after, columns } of tables) {
    if (after === null) console.info(`${name} 旧占位 ${before} 行 → 表已移除`);
    else console.info(`${name} ${before} → ${after} 行，${columns} 个持久列逐行一致`);
  }
  const retained = tables.filter(({ after }) => after !== null);
  const total = (list, field) => list.reduce((sum, table) => sum + table[field], 0);
  console.info(
    `旧库 ${tables.length} 张表，保留 ${retained.length} 张表，共 ${total(retained, "after")} 行、${total(retained, "columns")} 列`,
  );
  console.info("旧占位表和活动临时列已移除，未完成的名单回执仅保留原申请人，重复迁移后数据一致");
  console.info(
    `扩展迁移 ${merged} → ${extended}，${extensionTables.length} 张表、${total(extensionTables, "after")} 行、${total(extensionTables, "columns")} 个旧列的结构和内容逐行一致`,
  );
  console.info("起草预算表为空，广场和反馈均归原入口，旧活动的停用入口列表均为空");
  console.info(
    `旧六模板均能读取及暂停报名。候补和取消迁移前后核对 ${queueTables.length} 表、${total(queueTables, "after")} 行、${total(queueTables, "columns")} 个旧列`,
  );
  console.info(
    `申请版本升级核对 ${decisionTables.length} 表、${total(decisionTables, "after")} 行、${total(decisionTables, "columns")} 个旧列。旧审批已失效，积压未补发，本轮第 4 版可打开。验证操作已回滚`,
  );
  console.info(
    `入场记录升级核对 ${admissionTables.length} 表、${total(admissionTables, "after")} 行、${total(admissionTables, "columns")} 个旧列。旧在场者缺失的日期仍为空，退出、再申请和撤回后仍保留入场事实`,
  );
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
