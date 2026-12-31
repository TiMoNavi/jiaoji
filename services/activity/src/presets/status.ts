import {
  type ActivityPresetIssue,
  ActivityPresetStatus,
  type EventTemplateId,
  defaultTemplateId,
  type EventGate,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { membersOf, moduleOf } from "../service/states";
import { wire } from "../service/store";
import type { Row, ActivitySignups } from "../service/types";
import type { SetupRow } from "../integration";

interface Inspection {
  template: EventTemplateId;
  rows: SetupRow[];
  selected: Set<string>;
  admissions?: ReadonlyMap<string, string>;
}

function issue(
  row: SetupRow,
  field: ActivityPresetIssue["field"],
  action: string,
): ActivityPresetIssue {
  const { kind, title } = moduleOf(row.kind);
  return { activity_id: row.id, kind, field, message: `${action}，或先关闭${title}。` };
}

function invalidSettings(row: SetupRow, { rows }: Inspection) {
  const module = moduleOf(row.kind);
  const config = (module.setupConfig ?? module.config).safeParse(row.config);
  if (!config.success) return issue(row, "config", "请检查并重新保存板块设置");
  for (const id of Object.values(row.links)) {
    const source = rows.find((item) => item.id === id);
    if (!source) return issue(row, "links", "请重新选择本场的板块");
  }
  try {
    wire(module, config.data, row.links, rows);
  } catch (error) {
    if (!(error instanceof AppError && error.code === "validation_failed")) {
      throw error;
    }
    const failure = module.wiringIssue;
    if (failure) return issue(row, failure.field, failure.action);
    return issue(row, "config", `${error.message}，请重新设置`);
  }
}

function inspect(row: SetupRow, inspection: Inspection) {
  const invalid = invalidSettings(row, inspection);
  if (invalid) return [invalid];
  const issues = moduleOf(row.kind).setupIssues?.({ ...inspection, row }) ?? [];
  return issues.map(({ field, action }) => issue(row, field, action));
}

export async function setupAdmissions(signups: ActivitySignups, eventId: string, rows: SetupRow[]) {
  if (!rows.some((row) => row.open && moduleOf(row.kind).setupMembership)) return;
  return (await membersOf({ signups }, eventId)).admissions;
}

/** 检查配置、连线和仍然有效的任命。
 * 已配好的来源后来关闭时，签到补录、历史奖项等仍按各板块的原有规则处理。
 * 上游缺配置则连带隐藏所有依赖，不能把缺失的签到条件误当作全员可抽奖。
 */
export function configuredRows<T extends SetupRow>(
  rows: T[],
  event?: Pick<EventGate, "template_id">,
  admissions?: ReadonlyMap<string, string>,
) {
  const template = event?.template_id ?? defaultTemplateId;
  const selected = new Set<string>();
  const incomplete = new Set<string>();
  for (const row of rows) {
    const inspection = {
      template,
      rows,
      admissions,
      selected: row.open ? selected : new Set<string>(),
    };
    if (inspect(row, inspection).length) incomplete.add(row.id);
  }
  let previous;
  do {
    previous = incomplete.size;
    for (const row of rows) {
      if (Object.values(row.links).some((id) => incomplete.has(id))) incomplete.add(row.id);
    }
  } while (previous !== incomplete.size);
  return rows.filter((row) => !incomplete.has(row.id));
}

export function assertConfigured(
  row: SetupRow,
  rows: SetupRow[],
  event: EventGate | undefined,
  admissions: ReadonlyMap<string, string>,
) {
  if (!configuredRows(rows, event, admissions).some((item) => item.id === row.id))
    throw new AppError("conflict", "这个入口暂时不可用，请刷新活动页或联系主办方");
}

export function summarizePreset(
  template: EventTemplateId,
  rows: Row[],
  created: boolean,
  admissions?: ReadonlyMap<string, string>,
) {
  const ready = configuredRows(rows, { template_id: template }, admissions);
  const configured = new Set(ready.map((row) => row.id));
  const selected = new Set<string>();
  function preparationIssues(row: Row) {
    // 先核对板块自身，不能让关闭来源的建议遮住缺项或跳过重复检查。
    const issues = inspect(row, { template, rows, admissions, selected });
    const links = Object.values(row.links);
    const sources = rows.filter((source) => links.includes(source.id));
    const missing = sources.find((source) => !configured.has(source.id));
    if (missing && !issues.length)
      issues.push(issue(row, "links", `请先补齐关联板块“${missing.title}”的设置`));
    const closed = sources.find((source) => !source.open && configured.has(source.id));
    if (closed) issues.push(issue(row, "links", `请重新打开“${closed.title}”或更换连接`));
    return issues;
  }
  return ActivityPresetStatus.parse({
    created,
    activities: rows.map(({ id, kind, title, open, links }) => ({
      id,
      kind,
      title,
      open,
      configured: configured.has(id),
      links,
    })),
    issues: rows.filter((row) => row.open).flatMap(preparationIssues),
  });
}
