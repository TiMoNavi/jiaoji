import { displayOf } from "../module-view";
import { sourcesFor } from "../resource-links";
import {
  ACTIVITY_KINDS,
  activityMap,
  blockDefinition,
  type ActivityKind,
  type ActivityView,
  type ScheduleItem,
} from "@jiaoji/schema";
import type { Checkin, Schedule } from "../activity-types";
import { boundaries, type EventClock } from "./clock";

export const labels = activityMap((item) => item.title);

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

export function schedulesFor(items: ActivityView[]): Schedule[] {
  return sourcesFor(items, "sessions").filter(
    (item): item is Schedule =>
      "items" in item.config && Array.isArray(item.config.items) && "favorites" in item.data,
  );
}

function acceptsSessions(kind: ActivityKind) {
  const block = blockDefinition(kind);
  return (
    block.needs.sessions === "sessions" &&
    block.provides.includes("attendees") &&
    block.settings.some((field) => field.key === "item_id") &&
    !!deskFor(kind)
  );
}

export function gatesFor(items: ActivityView[]): Checkin[] {
  return items.filter(
    (item): item is Checkin =>
      acceptsSessions(item.kind) && "item_id" in item.config && "checked_in_at" in item.data,
  );
}

/** 存在多种接收者时不代选，已有连接仍按原实例进入。 */
export function sessionGateKind() {
  const kinds = ACTIVITY_KINDS.filter(acceptsSessions);
  return kinds.length === 1 ? kinds[0] : undefined;
}

export function deskFor(kind: ActivityKind) {
  const block = blockDefinition(kind);
  const desk = displayOf(kind).desk;
  if (!block.home.checkInDesk || !desk) return;
  const actions = Object.keys(block.actions).filter((name) =>
    block.actions[name]?.includes("onsite"),
  );
  const action = actions[0];
  if (actions.length === 1 && action) return { ...desk, action };
}

export function deskAccess(activity: ActivityView, clock: EventClock, manager: boolean) {
  const desk = deskFor(activity.kind);
  if (!desk || clock.draft || (!manager && statusOf(activity, clock) !== "已开放"))
    return "blocked";
  const { opening } = boundaries(activity);
  if (opening && !(Date.parse(opening) <= clock.now)) {
    return manager && desk.read(activity).hasRecords ? "corrections" : "blocked";
  }
  return "open";
}
