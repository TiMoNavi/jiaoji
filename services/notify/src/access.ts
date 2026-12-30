import type {
  InternalApi,
  NOTIFICATION_TARGET,
  NotificationKind,
  NotificationOpen,
  NotificationTarget,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { Notification, Job } from "./db";

type EventRef = { event_id: string };

export interface NotifySources {
  clock?: () => Date;
  introductionWindowMs?: number;
  events: {
    gates: (input: {
      event_ids: string[];
    }) => Promise<{ events: { id: string; status: string }[] }>;
    context: (
      input: EventRef,
    ) => Promise<{ context: { id: string; phase_version?: number } | null }>;
  };
  signups: {
    managers: (input: EventRef) => Promise<{ ids: string[] }>;
    activeMembers: (input: EventRef) => Promise<{ ids: string[] }>;
    membership: (
      input: EventRef & { user_id: string },
    ) => Promise<{ member: { state: string } | null }>;
  };
  identity: {
    cards: (input: { ids: string[] }) => Promise<{ cards: { id: string; status: string }[] }>;
    isDeleting: (input: { user_id: string }) => Promise<{ deleting: boolean }>;
  };
  notificationTarget?: InternalApi<{
    notificationTarget: typeof NOTIFICATION_TARGET;
  }>["notificationTarget"];
}

export function now(sources: NotifySources) {
  return sources.clock?.() ?? new Date();
}

export async function published(sources: NotifySources, eventId: string) {
  const { events } = await sources.events.gates({ event_ids: [eventId] });
  return events.some((event) => event.id === eventId && event.status === "published");
}

export async function currentPhase(
  sources: NotifySources,
  row: Pick<Job, "eventId" | "targetId" | "version">,
) {
  if (row.targetId !== row.eventId) return false;
  const { context } = await sources.events.context({ event_id: row.eventId });
  return context?.id === row.eventId && context.phase_version === row.version;
}

export const unavailable = () =>
  new AppError("unavailable", "暂时无法确认通知状态，请稍后重试或回活动查看。");

export async function access(sources: NotifySources, userId: string, eventId: string) {
  try {
    if (!(await published(sources, eventId))) return "expired";
    const { member } = await sources.signups.membership({ event_id: eventId, user_id: userId });
    return member?.state === "active" ? "active" : member ? "inactive" : "forbidden";
  } catch {
    throw unavailable();
  }
}

const titles: Record<NotificationKind, string> = {
  export_ending: "活动将在 24 小时内结束，请按需导出报名资料",
  export_week: "报名资料将在 7 天内清理，请按需导出",
  export_day: "报名资料将在 24 小时内清理，请按需导出",
  approval: "你的报名状态有更新",
  announcement: "活动有新公告",
  event_change: "活动的时间或地点有更新",
  event_cancelled: "活动已取消",
  waitlist_promoted: "候补成功，已为你留好名额",
  schedule: "活动日程有调整",
  activity_update: "主办方开放了新的活动内容",
  phase: "活动已切换时段",
  team_request: "你收到了一条入队申请",
  team_result: "你的入队申请有更新",
  introduction: "你收到了一条好友申请",
  introduction_result: "你的好友申请有更新",
  report_result: "你的举报有处理结果",
};

export function describe(row: Notification, active: boolean) {
  const kind = active || row.kind === "approval" ? row.kind : null;
  return {
    id: row.id,
    kind,
    title: kind ? titles[kind] : "活动权限已变更，请联系主办方。",
    occurred_at: row.occurredAt.toISOString(),
    read_at: row.readAt?.toISOString() ?? null,
  };
}

async function available(sources: NotifySources, row: Notification, target: NotificationTarget) {
  try {
    if (row.kind === "phase") return { available: await currentPhase(sources, row) };
    if (row.kind === "approval") return { available: row.eventId === row.targetId };
    const result = await sources.notificationTarget?.({ ...target, user_id: row.recipientId });
    return result ?? { available: false };
  } catch {
    throw unavailable();
  }
}

export const expired = () => ({
  status: "expired" as const,
  message: "这条通知的内容已失效，请回活动查看最新信息。",
});

export async function denied(sources: NotifySources, row: Notification) {
  const status = await access(sources, row.recipientId, row.eventId);
  if (status === "expired") return expired();
  if (status === "forbidden" || (status === "inactive" && row.kind !== "approval")) {
    return { status: "forbidden" as const, message: "你目前无权查看这项内容，请联系主办方。" };
  }
}

export async function resolveTarget(
  sources: NotifySources,
  row: Notification,
): Promise<NotificationOpen> {
  const rejection = await denied(sources, row);
  if (rejection) return rejection;
  const target = {
    event_id: row.eventId,
    kind: row.kind,
    target_id: row.targetId,
    version: row.version,
  };
  const checked = await available(sources, row, target);
  if (!checked.available) return expired();
  const instance =
    "instance_id" in checked &&
    checked.instance_id &&
    (row.kind === "announcement" || row.kind === "report_result")
      ? { instance_id: checked.instance_id }
      : {};
  return { status: "available", target: { ...target, ...instance } };
}
