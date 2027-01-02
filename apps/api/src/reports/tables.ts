import type { ReportTable } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import {
  unavailable,
  type Actor,
  type ActivityReport,
  type Reconciliation,
  type ReportSources,
} from "./access";
import { enrolled, reconcile, registrations } from "./registration";

type ActivityTable = ActivityReport["tables"][number];

// 逐列列明允许带走的内容，新增板块不会自动把内部数据变成导出表。
const signIn = ["姓名", "签到时间", "方式", "到场状态"];
const columns = new Map([
  ["签到", signIn],
  ["项目看板", ["项目", "队伍", "成员", "简介", "链接", "项目缺口", "最后修改"]],
  ["比赛", ["赛道", "名次", "项目", "队伍或个人", "平均分", "评委数", "票数"]],
  ["抽奖", ["奖项", "姓名"]],
  ["打卡任务", ["姓名", "完成任务数"]],
]);

export function activityColumns(name: string) {
  if (name === "签到汇总") return ["明细文件", "会场与环节", "签到人次", "到场人数（去重）"];
  return columns.get(name.replace(/ [1-9]\d*$/, ""));
}

function visitKeys(table: ActivityTable, current: ReadonlySet<string>) {
  const ids = table.admission_ids;
  if (!ids) return [];
  const keys = ids.filter((key): key is string => key !== null).map((key) => key.toLowerCase());
  if (ids.length !== table.rows.length || new Set(keys).size !== keys.length) throw unavailable();
  return ids.map((id) => (id && current.has(id.toLowerCase()) ? id : null));
}

function activityTable(
  table: ActivityTable,
  allowed: string[],
  source: Reconciliation,
  current: ReadonlySet<string>,
): ReportTable {
  const signed = allowed === signIn;
  const visits = signed ? visitKeys(table, current) : [];
  const fields = allowed.filter((column) => table.columns.includes(column));
  if (!fields.length || new Set(table.columns).size !== table.columns.length) throw unavailable();
  const indexes = fields.map((column) => table.columns.indexOf(column));
  const extra = reconcile(source);
  const rows = table.rows.map((row, index) => {
    if (row.length !== table.columns.length) throw unavailable();
    const cells = indexes.map((i) => row[i]!);
    return signed ? [...cells, ...extra(visits[index])] : cells;
  });
  return { name: table.name, columns: signed ? [...fields, "班级", "报名答卷"] : fields, rows };
}

export async function exportTable(sources: ReportSources, actor: Actor, name: string) {
  const registration = name === "报名表" || name === "报名名单";
  const fields = activityColumns(name);
  const missing = () => new AppError("not_found", "没有这张表");
  if (!registration && !fields) throw missing();
  // 所有逐人明细都需核对当前管理权限和资料保留期。失败时不使用旧值。
  const source = await sources.rosters.reconciliation(actor);
  if (!fields) return registrations(sources, actor.event_id, name, source);
  const { tables } = await sources.activities.report(actor);
  const found = tables.find((table) => table.name === name);
  if (!found) throw missing();
  const current =
    fields === signIn
      ? new Set(enrolled(await sources.signups.roster({ event_id: actor.event_id })).values())
      : new Set<string>();
  return activityTable(found, fields, source, current);
}
