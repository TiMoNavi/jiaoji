import { displayOf } from "../module-view";
import { activityMap, type ActivityView, type ScheduleItem } from "@jiaoji/schema";
import type { Checkin, Contest, Schedule, Tasks } from "../activity-types";
import { boundaries, type EventClock } from "./clock";

export const labels = activityMap((item) => item.title);
export { signedCount } from "../modules/checkin/view";

export function statusOf(item: ActivityView, clock: EventClock) {
  const { opening, closing } = boundaries(item);
  if (!item.open) return "已关闭";
  const display = displayOf(item.kind);
  const override = display.status?.(item);
  if (override) return override;
  if (clock.draft) return "发布后生效";
  if (opening && !(Date.parse(opening) <= clock.now)) return "未到开放时间";
  if (closing && clock.now >= Date.parse(closing)) return "已截止";
  if (clock.ended) return display.ended ?? "活动已结束";
  return "已开放";
}

export function brief(item: ActivityView) {
  return displayOf(item.kind).brief(item);
}
export function sessionPatch(activity: Checkin, value: string) {
  const [schedule, item] = value.split(":");
  return {
    config: { ...activity.config, item_id: item ?? null },
    links: schedule ? { sessions: schedule } : {},
  };
}

export function checkinPlan(gates: Checkin[], schedule: Schedule, session: ScheduleItem) {
  const linked = gates.filter((gate) => gate.links.sessions === schedule.id);
  const existing = linked.find((gate) => gate.config.item_id === session.id);
  if (existing) return { kind: "existing", activity: existing } as const;
  const reuse = linked.find(
    (gate) => gate.open && !gate.config.item_id && !gate.data.present?.length,
  );
  if (reuse) return { kind: "reuse", activity: reuse } as const;
  return { kind: "new" } as const;
}

type Config = Contest["config"];

export function scoreConfig(
  config: Config,
  names: string,
  criteria: Config["criteria"],
  votes: number,
) {
  const tracks = names
    .split(/[、,，]/)
    .map((value) => value.trim())
    .filter(Boolean);
  if (
    tracks.length > 8 ||
    tracks.some((t) => t.length > 20) ||
    tracks.length !== new Set(tracks).size
  ) {
    throw new Error("最多设置 8 条赛道，每条 20 字以内，名称不能重复");
  }
  if (!Number.isInteger(votes) || votes < 0 || votes > 10) throw new Error("每人可投 0 至 10 票");
  const items = criteria.map((item) => ({ ...item, name: item.name.trim() }));
  if (
    !items.length ||
    items.length > 8 ||
    items.some((item) => !item.name || item.name.length > 20)
  ) {
    throw new Error("请填写 1 至 8 项评分标准，每项名称 20 字以内");
  }
  if (items.some((item) => !Number.isInteger(item.max) || item.max < 1 || item.max > 100)) {
    throw new Error("每项满分请填 1 至 100 的整数");
  }
  return { ...config, tracks, criteria: items, audience_votes: votes };
}

export function deskAccess(activity: Checkin | Tasks, clock: EventClock, manager: boolean) {
  if (clock.draft || (!manager && statusOf(activity, clock) !== "已开放")) return "blocked";
  const opening = activity.config.opens_at;
  if (opening && !(Date.parse(opening) <= clock.now)) {
    const records = activity.kind === "tasks" ? activity.data.progress : activity.data.present;
    return manager && records?.length ? "corrections" : "blocked";
  }
  return "open";
}
