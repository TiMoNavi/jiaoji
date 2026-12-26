import {
  type ActivityPresetIssue,
  ActivityPresetStatus,
  CheckinConfig,
  ContestConfig,
  type EventTemplateId,
  LotteryConfig,
  ScheduleConfig,
  TasksConfig,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { moduleOf } from "../service/states";
import { wire } from "../service/store";
import type { Row } from "../service/types";

interface Inspection {
  template: EventTemplateId;
  rows: Row[];
  selected: Set<string>;
}

function issue(row: Row, field: ActivityPresetIssue["field"], action: string): ActivityPresetIssue {
  const { kind, title } = moduleOf(row.kind);
  return { activity_id: row.id, kind, field, message: `${action}，或先关闭${title}。` };
}

function invalidSettings(row: Row, rows: Row[]) {
  const module = moduleOf(row.kind);
  const config = module.config.safeParse(row.config);
  if (!config.success) return issue(row, "config", "请检查并重新保存板块设置");
  for (const id of Object.values(row.links)) {
    const source = rows.find((item) => item.id === id);
    if (!source) return issue(row, "links", "请重新选择本场的板块");
    if (!source.open) {
      const title = moduleOf(source.kind).title;
      return issue(row, "links", `请重新打开${title}或更换连接`);
    }
  }
  try {
    wire(module, config.data, row.links, rows);
  } catch (error) {
    if (!(error instanceof AppError && error.code === "validation_failed")) {
      throw error;
    }
    if (row.kind === "checkin") return issue(row, "item_id", "请重新选择日程中的环节");
    return issue(row, "config", `${error.message}，请重新设置`);
  }
}

function inspectCheckin(row: Row, inspection: Inspection) {
  const academic = inspection.template === "academic";
  if (!academic && !row.links.sessions) return [];
  const item = CheckinConfig.parse(row.config).item_id;
  if (!item) {
    const action = academic
      ? "请接入日程并选择需要签到的环节"
      : "请选择签到环节，或解除日程连接改为整场签到";
    return [issue(row, "item_id", action)];
  }
  if (!academic) return [];
  const key = row.links.sessions + ":" + item;
  if (inspection.selected.has(key)) {
    return [issue(row, "item_id", "这个环节已有签到，请换一个环节")];
  }
  inspection.selected.add(key);
  return [];
}

function inspectLottery(row: Row, rows: Row[]) {
  const config = LotteryConfig.parse(row.config);
  const issues: ActivityPresetIssue[] = [];
  if (!config.prizes.length) issues.push(issue(row, "prizes", "请添加至少一个奖项"));
  const source = rows.find((item) => item.id === row.links.completions);
  const count = source && TasksConfig.safeParse(source.config).data?.tasks.length;
  if (count && config.min_tasks > count) {
    issues.push(issue(row, "min_tasks", `请将抽奖门槛降到 ${count} 项以内或增加任务`));
  }
  return issues;
}

function inspect(row: Row, inspection: Inspection) {
  const invalid = invalidSettings(row, inspection.rows);
  if (invalid) return [invalid];
  const issues: ActivityPresetIssue[] = [];
  switch (row.kind) {
    case "checkin":
      return inspectCheckin(row, inspection);
    case "schedule":
      if (!ScheduleConfig.parse(row.config).items.length) {
        issues.push(issue(row, "items", "请添加至少一个日程环节"));
      }
      break;
    case "contest":
      if (!row.links.entries) issues.push(issue(row, "links", "请接入项目看板"));
      if (!ContestConfig.parse(row.config).judges.length) {
        issues.push(issue(row, "judges", "请从本场成员中指定评委"));
      }
      break;
    case "tasks":
      if (!TasksConfig.parse(row.config).tasks.length) {
        issues.push(issue(row, "tasks", "请添加至少一个打卡任务"));
      }
      break;
    case "lottery":
      return inspectLottery(row, inspection.rows);
  }
  return issues;
}

export function summarizePreset(template: EventTemplateId, rows: Row[], created: boolean) {
  const inspection = { template, rows, selected: new Set<string>() };
  return ActivityPresetStatus.parse({
    created,
    activities: rows.map(({ id, kind, title, open, links }) => ({ id, kind, title, open, links })),
    issues: rows.filter((row) => row.open).flatMap((row) => inspect(row, inspection)),
  });
}
