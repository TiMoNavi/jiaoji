import { CheckinConfig, eventTemplate } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { sessionLabel } from "../../attendance/boards";
import type { ActivityIntegration, InspectSettings, SetupIssue } from "../../integration";
import type { Row } from "../../service/types";

export function checkinIssues({ row, template, selected }: InspectSettings): SetupIssue[] {
  const sessionsRequired = eventTemplate(template).sessionsRequired;
  if (!sessionsRequired && !row.links.sessions) return [];
  const item = CheckinConfig.parse(row.config).item_id;
  if (!item) {
    const action = sessionsRequired
      ? "请接入日程并选择需要签到的环节"
      : "请选择签到环节，或解除日程连接改为整场签到";
    return [{ field: "item_id", action }];
  }
  if (!sessionsRequired) return [];
  const key = row.links.sessions + ":" + item;
  if (selected.has(key)) return [{ field: "item_id", action: "这个环节已有签到，请换一个环节" }];
  selected.add(key);
  return [];
}

export function copyCheckin(value: unknown, links: Readonly<Row["links"]>): CheckinConfig {
  if (!links.sessions) {
    const old = CheckinConfig.safeParse(value);
    if (!old.success || old.data.item_id) {
      throw new AppError("validation_failed", "原活动的分场签到未连接日程，请重新连接后再复制");
    }
  }
  // 新场的日期未定，不能沿用旧场的环节或开放时间。
  return { item_id: null };
}

export const checkinFields: NonNullable<ActivityIntegration["displayFields"]> = (
  row,
  rows,
  isManager,
  closedSources,
) =>
  isManager || !closedSources?.has("sessions") ? { session_label: sessionLabel(row, rows) } : {};
