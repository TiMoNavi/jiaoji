import { randomUUID } from "node:crypto";
import { type ActivityKind, TasksConfig } from "@jiaoji/schema";
import { previous, copyLabel } from "./labels";
import { moduleOf } from "../service/states";
export { copyLabel } from "./labels";
function taskSettings(value: unknown): TasksConfig {
  return {
    tasks: previous(TasksConfig, value).tasks.map(({ title, verify }, index) => ({
      id: randomUUID(),
      title: copyLabel(title, "任务 " + (index + 1)),
      verify,
      description: "",
    })),
    closes_at: null,
  };
}

export function copySettings(
  kind: ActivityKind,
  value: unknown,
  links: Readonly<Record<string, string>> = {},
) {
  const item = moduleOf(kind);
  if (item.copySettings) return item.copySettings(value, links);
  switch (kind) {
    case "schedule":
      // 每个环节必须有开始时间。新场日期未定，保留日程板块，等创建者重新安排环节。
      return { items: [] };
    case "checkin":
      return { item_id: null };
    case "tasks":
      return taskSettings(value);
    default:
      return item.defaultConfig();
  }
}
