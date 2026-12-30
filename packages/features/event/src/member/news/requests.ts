import { api, ApiFailure } from "@jiaoji/api-client";
import {
  ContentReport,
  findBlock,
  MemberHome,
  MyEvents,
  NotificationOpen,
  NotificationPage,
  isExportReminder,
  type NotificationItem,
  type NotificationKind,
  type NotificationTarget,
} from "@jiaoji/schema";
import { reportScopeMatches } from "@jiaoji/web-kit/event/report-content";
import type { HomeDestination, SlotUpdate } from "../types";
import { noticeFor, publicMessage, reportTitle, visibleSlot } from "../entries";

export type NewsAction = "all" | { item: NotificationItem; mode: "read" | "open" };
type Result = {
  destination?: HomeDestination;
  href?: string;
  receipt?: string;
  grantId?: string;
  notice?: NotificationTarget;
  message?: string;
  confirmed?: SlotUpdate;
};

const root = (eventId: string) => `/events/${eventId}/notifications`;

export async function loadNotifications(eventId: string, signal: AbortSignal, cursor?: string) {
  const query = cursor ? "?cursor=" + encodeURIComponent(cursor) : "";
  const data = await api(root(eventId) + query, "GET", undefined, signal);
  return NotificationPage.parse(data);
}

const destinations: Partial<Record<NotificationKind, HomeDestination>> = {
  approval: "registration",
  waitlist_promoted: "registration",
  event_change: "intro",
  phase: "intro",
  introduction: "inbox",
  introduction_result: "inbox",
  export_ending: "reports",
  export_week: "reports",
  export_day: "reports",
};

// 通知只给举报编号，结果分别由广场和现场板块保管。两处都会重新核对本场和本人的权限。
async function decision(target: NotificationTarget, signal: AbortSignal) {
  const event = `/events/${target.event_id}`;
  const path =
    `/content-reports/${target.target_id}` +
    (target.instance_id ? "?instance_id=" + target.instance_id : "");
  const data = await api(event + path, "GET", undefined, signal).catch(async (failure) => {
    if (
      target.instance_id ||
      signal.aborted ||
      !(failure instanceof ApiFailure) ||
      failure.code === "unauthorized"
    )
      throw failure;
    return api(event + "/activities" + path, "GET", undefined, signal);
  });
  const report = ContentReport.parse(data);
  if (
    report.id !== target.target_id ||
    report.event_id !== target.event_id ||
    report.version !== target.version ||
    !reportScopeMatches(report, target.instance_id) ||
    report.status === "pending"
  )
    throw new ApiFailure("gone", "举报结果有变化，请刷新后重试。");
  const outcome = report.status === "hidden" ? "撤下" : "保留";
  return { message: `主办方已${outcome}你举报的${reportTitle(report.target_kind)}。` };
}

/** 更新通知指向本场的一个实例，不能按通知名挑选首个同类板块。 */
async function opening(target: NotificationTarget, signal: AbortSignal): Promise<Result> {
  const path = "/events/" + target.event_id + "/home";
  const home = MemberHome.pick({ event_id: true, slots: true })
    .strip()
    .parse(await api(path, "GET", undefined, signal));
  const slot = home.slots.find((s) => s.activity?.activity_id === target.target_id);
  if (
    home.event_id !== target.event_id ||
    !slot ||
    !visibleSlot(slot) ||
    !findBlock(slot.kind)?.notifications.includes(target.kind)
  )
    return { message: "内容已失效，请回活动查看最新信息。" };
  return { destination: slot.kind, notice: target, confirmed: home };
}

function verifyScope(eventId: string, item: NotificationItem, target: NotificationTarget) {
  const eventOnly =
    participationNotice(target) || target.kind === "phase" || isExportReminder(target.kind);
  if (
    target.event_id !== eventId ||
    target.kind !== item.kind ||
    (eventOnly && (target.target_id !== eventId || target.instance_id))
  )
    throw new ApiFailure("gone", "通知内容有变化，请刷新后重试。");
}

export type Participation = { eventId: string; eventHref?: string };

export function participationNotice(item: Pick<NotificationItem, "kind">) {
  return (
    item.kind === "approval" ||
    item.kind === "event_cancelled" ||
    item.kind === "waitlist_promoted" ||
    item.kind === "event_change"
  );
}

export async function latestParticipation(eventId: string, signal: AbortSignal) {
  try {
    const page = await loadNotifications(eventId, signal);
    return page.items.find(participationNotice);
  } catch (failure) {
    // 管理列表也包含没有报名的创建者。他没有取消通知，不显示入口。
    if (failure instanceof ApiFailure && failure.code === "forbidden") return undefined;
    throw failure;
  }
}

// 取消后候补和待审核的人可以读自己的通知，但没有场内权限。旧卡片上的邀请码不能替代当前资格。
async function returnPath(target: NotificationTarget, signal: AbortSignal, card?: Participation) {
  const id = target.event_id;
  if (card && card.eventId !== id) throw new ApiFailure("gone", "请刷新我的活动。");
  const { joined, organized } = MyEvents.parse(await api("/events", "GET", undefined, signal));
  // 已报名的管理员在列表中归为“我主办”。原始收件资格由服务端 open 校验。
  const event =
    joined.find((entry) => entry.id === id && entry.role === "member") ??
    organized.find(
      (entry) => entry.id === id && entry.role === "organizer" && entry.state === "active",
    );
  const cancelled = target.kind === "event_cancelled";
  if (!event && target.kind === "approval")
    return { receipt: "你已不在本场报名名单中。如有疑问，请联系主办方。" };
  if (!event || event.status !== (cancelled ? "cancelled" : "published"))
    throw new ApiFailure("gone", "报名状态已变化，请刷新我的活动。");
  if (!["pending", "active", "waitlisted"].includes(event.state))
    throw new ApiFailure("gone", "你已不在本场报名名单中，请刷新我的活动。");
  if (event.state !== "active" || !event.code) return { href: "/events#event-" + id };
  const href = "/e/" + event.code;
  if (card?.eventHref && card.eventHref !== href)
    throw new ApiFailure("gone", "活动链接已变化，请刷新我的活动。");
  return { href: cancelled ? href : href + "#" + destinations[target.kind] };
}

async function resolve(
  eventId: string,
  item: NotificationItem,
  signal: AbortSignal,
  card?: Participation,
): Promise<Result> {
  const data = await api(`${root(eventId)}/${item.id}/open`, "GET", undefined, signal);
  const result = NotificationOpen.parse(data);
  if (result.status === "forbidden") throw new ApiFailure("forbidden", result.message);
  if (result.status !== "available")
    return { message: result.message || "内容已失效，请回活动查看最新信息。" };
  const target = result.target;
  verifyScope(eventId, item, target);
  if (card && !participationNotice(item)) throw new ApiFailure("gone", "请重新打开本场通知。");
  if (target.kind === "event_cancelled" || card) return returnPath(target, signal, card);
  // 合并通知指向本场收件箱，不能把场次编号当成某一条介绍的编号。
  if (target.kind === "introduction" && target.target_id === eventId)
    return { destination: "inbox" };
  if (target.kind === "introduction" || target.kind === "introduction_result")
    return { destination: "inbox", grantId: target.target_id };
  if (target.kind === "activity_update") return opening(target, signal);
  const route = noticeFor(target.kind);
  if (route) return { destination: route.destination, notice: target };
  if (target.kind === "report_result") return decision(target, signal);
  if (target.kind === "announcement")
    return {
      destination:
        target.target_id === eventId ? "announcement" : (publicMessage() ?? "announcement"),
      ...(target.instance_id && target.target_id !== eventId ? { notice: target } : {}),
    };
  return { destination: destinations[target.kind] ?? "intro" };
}

export async function actOnNotification(
  eventId: string,
  action: NewsAction,
  signal: AbortSignal,
  card?: Participation,
) {
  const result =
    action !== "all" && action.mode === "open"
      ? await resolve(eventId, action.item, signal, card)
      : {};
  const mark =
    action === "all" ||
    (action.item.read_at === null && !(participationNotice(action.item) && result.message));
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
