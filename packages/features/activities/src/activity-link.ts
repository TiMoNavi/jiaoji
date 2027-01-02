import { displayOf } from "./module-view";
import {
  blockDefinition,
  NotificationTarget,
  type ActivityKind,
  type ActivityView,
} from "@jiaoji/schema";
import { stageOf } from "./activity-state";

type Link = {
  activity?: string;
  target?: string;
  source?: string;
  notice?: NotificationTarget | null;
};

function single(params: URLSearchParams, key: string) {
  const values = params.getAll(key);
  return values.length === 1 ? values[0]?.toLowerCase() : undefined;
}

function readNotice(params: URLSearchParams, eventId: string, panel: ActivityKind) {
  const kind = single(params, "notice");
  const rule = displayOf(panel).notice;
  if (!kind || !rule || !blockDefinition(panel).notifications.includes(kind)) return null;
  if (params.has(rule.address === "activity" ? "target" : "activity")) return null;
  const parsed = NotificationTarget.safeParse({
    kind,
    event_id: single(params, "notice_event"),
    target_id: single(params, rule.address),
    version: Number(single(params, "notice_version")),
  });
  return parsed.success && parsed.data.event_id === eventId.toLowerCase() ? parsed.data : null;
}

export function activityLink(
  eventId: string,
  kind: ActivityKind | undefined,
  location?: Pick<Location, "hash" | "search" | "href">,
): Link {
  if (!location || !kind || location.hash !== "#" + kind) return {};
  const params = new URLSearchParams(location.search);
  if (params.has("notice") || params.has("notice_event") || params.has("notice_version"))
    return { source: location.href, notice: readNotice(params, eventId, kind) };
  return { activity: single(params, "activity"), target: single(params, "target") };
}

function matches(activity: ActivityView, notice: NotificationTarget, ended: boolean) {
  const rule = displayOf(activity.kind).notice;
  return (
    activity.open &&
    !!rule &&
    blockDefinition(activity.kind).notifications.includes(notice.kind) &&
    rule.matches(activity, notice, stageOf(activity, ended) === "active")
  );
}

/** 只用本次读取中仍可见的目标。通知失效时不能代选另一个板块或另一条申请。 */
export function selectionFor(
  options: ActivityView[],
  picked: string | undefined,
  ended: boolean,
  notice?: NotificationTarget | null,
) {
  if (notice === undefined) return options.find((item) => item.id === picked) ?? options[0];
  if (!notice) return;
  const matching = options.filter((item) => matches(item, notice, ended));
  return matching.length === 1 ? matching[0] : undefined;
}
