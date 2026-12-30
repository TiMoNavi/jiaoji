import {
  type ActivityPresetIssue,
  ActivityPresetStatus,
  type EventTemplateId,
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
    const failure = module.wiringIssue;
    if (failure) return issue(row, failure.field, failure.action);
    return issue(row, "config", `${error.message}，请重新设置`);
  }
}

function inspect(row: Row, inspection: Inspection) {
  const invalid = invalidSettings(row, inspection.rows);
  if (invalid) return [invalid];
  const issues = moduleOf(row.kind).setupIssues?.({ ...inspection, row }) ?? [];
  return issues.map(({ field, action }) => issue(row, field, action));
}

export function summarizePreset(template: EventTemplateId, rows: Row[], created: boolean) {
  const inspection = { template, rows, selected: new Set<string>() };
  return ActivityPresetStatus.parse({
    created,
    activities: rows.map(({ id, kind, title, open, links }) => ({ id, kind, title, open, links })),
    issues: rows.filter((row) => row.open).flatMap((row) => inspect(row, inspection)),
  });
}
