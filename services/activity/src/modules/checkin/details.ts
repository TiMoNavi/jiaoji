import { CheckinConfig, ScheduleConfig, eventTemplate, findBlock } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { currentAttendees } from "../../attendance/ledger";
import type { CheckinState } from "./index";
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

/** 只取本场已连接的日程项。讲者、资料与收藏者都不属于签到信息。 */
function sessionLabel(board: Row, rows: Row[]) {
  const itemId = (board.config as CheckinConfig).item_id;
  if (!board.links.sessions && !itemId) {
    const gates = rows.filter((row) => row.kind === board.kind && !row.links.sessions);
    const index = gates.findIndex((row) => row.id === board.id);
    return gates.length > 1 && index >= 0 ? `整场活动 · 第 ${index + 1} 处签到` : "整场活动";
  }
  const schedule = rows.find(
    (row) => row.id === board.links.sessions && findBlock(row.kind)?.provides.includes("sessions"),
  );
  const item = ScheduleConfig.safeParse(schedule?.config).data?.items.find(
    (row) => row.id === itemId,
  );
  if (!item) return "尚未选择环节";
  return [item.track, item.title, item.location].filter(Boolean).join(" · ");
}

export const checkinFields: NonNullable<ActivityIntegration["displayFields"]> = (
  row,
  rows,
  isManager,
  closedSources,
) =>
  isManager || !closedSources?.has("sessions") ? { session_label: sessionLabel(row, rows) } : {};

export const attendance: NonNullable<ActivityIntegration["attendance"]> = {
  field: "present",
  actions: ["scan", "mark"],
  read(records, members) {
    if (!records || typeof records !== "object" || Array.isArray(records))
      throw new AppError("conflict", "暂时无法核对签到记录，请刷新后重试");
    const present = records as CheckinState["present"];
    return {
      recorded: Object.keys(present).length > 0,
      userIds: currentAttendees(present, members),
    };
  },
  label(row, rows) {
    const session = sessionLabel(row, rows);
    return !row.links.sessions && row.title !== findBlock(row.kind)?.title
      ? row.title + " · " + session
      : session;
  },
};
