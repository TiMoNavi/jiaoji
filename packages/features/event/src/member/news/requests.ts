import { api, ApiFailure } from "@jiaoji/api-client";
import {
  ContentReport,
  NotificationOpen,
  NotificationPage,
  isExportReminder,
  type NotificationItem,
  type NotificationKind,
  type NotificationTarget,
} from "@jiaoji/schema";
import type { HomeDestination } from "../types";

export type NewsAction = "all" | { item: NotificationItem; mode: "read" | "open" };
type Result = {
  destination?: HomeDestination;
  grantId?: string;
  notice?: NotificationTarget;
  message?: string;
};

const root = (eventId: string) => `/events/${eventId}/notifications`;

export async function loadNotifications(eventId: string, signal: AbortSignal, cursor?: string) {
  const query = cursor ? "?cursor=" + encodeURIComponent(cursor) : "";
  const data = await api(root(eventId) + query, "GET", undefined, signal);
  return NotificationPage.parse(data);
}

const destinations = {
  approval: "registration",
  phase: "intro",
  schedule: "schedule",
  team_request: "team",
  team_result: "team",
  introduction: "inbox",
  introduction_result: "inbox",
  export_ending: "reports",
  export_week: "reports",
  export_day: "reports",
} satisfies Record<Exclude<NotificationKind, "announcement" | "report_result">, HomeDestination>;

const reported = { post: "广场帖子", team: "队伍招募", project: "作品" };

// 通知只给举报编号，结果分别由广场和现场板块保管。两处都会重新核对本场和本人的权限。
async function decision(target: NotificationTarget, signal: AbortSignal) {
  const event = `/events/${target.event_id}`;
  const path = `/content-reports/${target.target_id}`;
  const data = await api(event + path, "GET", undefined, signal).catch(async (failure) => {
    if (signal.aborted || !(failure instanceof ApiFailure) || failure.code === "unauthorized")
      throw failure;
    return api(event + "/activities" + path, "GET", undefined, signal);
  });
  const report = ContentReport.parse(data);
  if (
    report.id !== target.target_id ||
    report.event_id !== target.event_id ||
    report.version !== target.version ||
    report.status === "pending"
  )
    throw new ApiFailure("gone", "举报结果有变化，请刷新后重试。");
  const outcome = report.status === "hidden" ? "撤下" : "保留";
  return { message: `主办方已${outcome}你举报的${reported[report.target_kind]}。` };
}

async function resolve(
  eventId: string,
  item: NotificationItem,
  signal: AbortSignal,
): Promise<Result> {
  const data = await api(`${root(eventId)}/${item.id}/open`, "GET", undefined, signal);
  const result = NotificationOpen.parse(data);
  if (result.status === "forbidden") throw new ApiFailure("forbidden", result.message);
  if (result.status !== "available")
    return { message: result.message || "内容已失效，请回活动查看最新信息。" };
  const target = result.target;
  const eventOnly =
    target.kind === "approval" || target.kind === "phase" || isExportReminder(target.kind);
  if (
    target.event_id !== eventId ||
    target.kind !== item.kind ||
    (eventOnly && target.target_id !== eventId)
  )
    throw new ApiFailure("gone", "通知内容有变化，请刷新后重试。");
  // 合并通知指向本场收件箱，不能把场次编号当成某一条介绍的编号。
  if (target.kind === "introduction" && target.target_id === eventId)
    return { destination: "inbox" };
  if (target.kind === "introduction" || target.kind === "introduction_result")
    return { destination: "inbox", grantId: target.target_id };
  if (target.kind === "schedule" || target.kind === "team_request" || target.kind === "team_result")
    return { destination: destinations[target.kind], notice: target };
  if (target.kind === "report_result") return decision(target, signal);
  if (target.kind === "announcement")
    return { destination: target.target_id === eventId ? "announcement" : "plaza" };
  return { destination: destinations[target.kind] };
}

export async function actOnNotification(eventId: string, action: NewsAction, signal: AbortSignal) {
  const result =
    action !== "all" && action.mode === "open" ? await resolve(eventId, action.item, signal) : {};
  const mark = action === "all" || action.item.read_at === null;
  if (mark) {
    signal.throwIfAborted();
    const path = action === "all" ? "/read-all" : `/${action.item.id}/read`;
    await api(root(eventId) + path, "POST", undefined, signal);
  }
  return { ...result, mark };
}

export function newsError(failure: unknown) {
  return failure instanceof ApiFailure && failure.message
    ? failure.message
    : "暂时无法确认通知状态，请刷新后重试。";
}
