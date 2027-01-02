import { displayOf } from "./module-view";
import { blockDefinition } from "@jiaoji/schema";
import type { ActivityKind, ActivityView } from "@jiaoji/schema";

export type Stage = "upcoming" | "closed" | "ended" | "active" | "past";
export function closed(open: boolean, closesAt: string | null, now = Date.now()) {
  return !open || (closesAt !== null && !(now < Date.parse(closesAt)));
}
export function stageOf(activity: ActivityView, ended: boolean, now = Date.now()): Stage {
  const { open, config } = activity;
  if (!open) return "closed";
  if ("closes_at" in config && closed(true, config.closes_at ?? null, now)) return "past";
  if (ended && !blockDefinition(activity.kind).home.activeAfterEnd) return "ended";
  if ("opens_at" in config && config.opens_at != null && !(now >= Date.parse(config.opens_at)))
    return "upcoming";
  return "active";
}
export function displayTime(iso: string, zone: string, date = true) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: zone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    ...(date ? ({ month: "numeric", day: "numeric" } as const) : {}),
  }).format(new Date(iso));
}
export function availableActivities(
  items: ActivityView[],
  kind?: ActivityKind,
  requested?: string,
  exitOnly = false,
): ActivityView[] {
  // 本人原链接可以退出撤下的队伍，现场切换器始终只列开放板块。
  const linked =
    kind && requested
      ? items.find((item) => item.id === requested && item.kind === kind)
      : undefined;
  if (linked && (exitOnly || !linked.open)) {
    const view = displayOf(linked.kind).exit?.(linked);
    if (view) return [view];
  }
  if (exitOnly) return [];
  return items.filter(
    (item) =>
      item.open &&
      (!kind || item.kind === kind) &&
      blockDefinition(item.kind).pages.includes("member"),
  );
}
export function parseGaps(text: string) {
  const gaps = [
    ...new Set(
      text
        .split(/[，,、\n]/u)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
  const error =
    gaps.length > 8
      ? "最多可填 8 个缺口"
      : gaps.some((item) => item.length > 30)
        ? "每个缺口限 30 字"
        : "";
  return { gaps, error };
}
export function activityHref(
  code: string,
  item: Pick<ActivityView, "id" | "kind">,
  target?: string,
) {
  const query = new URLSearchParams({ activity: item.id });
  if (target) query.set("target", target);
  return "/e/" + encodeURIComponent(code) + "?" + query + "#" + item.kind;
}
