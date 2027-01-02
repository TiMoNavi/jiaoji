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
type Member = {
  state: string;
  event_id?: string;
  role?: string;
  joined_at?: string | null;
  /** 同进程的报名读端可给出本次申请最小决定版本，旧读端仍按入场时间核实。 */
  first_decision_version?: number;
};

type Viewer =
  | { status: "expired" | "forbidden" }
  | { status: "active" | "inactive" | "cancelled"; member: Member; joinedAt?: Date };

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
    membership: (input: EventRef & { user_id: string }) => Promise<{ member: Member | null }>;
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

export async function eventStatus(sources: NotifySources, eventId: string) {
  const { events } = await sources.events.gates({ event_ids: [eventId] });
  return events.find((event) => event.id === eventId)?.status;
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

export async function memberOf(sources: NotifySources, userId: string, eventId: string) {
  const { member } = await sources.signups.membership({ event_id: eventId, user_id: userId });
  return member?.event_id !== undefined && member.event_id !== eventId ? null : member;
}

export function cancellationRecipient(member: Member, eventId: string) {
  return (
    member.event_id === eventId &&
    member.role === "member" &&
    ["active", "pending", "waitlisted"].includes(member.state)
  );
}

export function decisionWindow(member: Member) {
  // 旧的简版报名读端只返回 state。完整读端的 pending + 空入场时间表示本轮还没有结果。
  if (member.role === "organizer" || (member.state === "pending" && member.joined_at === null))
    return null;
  const first = member.first_decision_version;
  if (first !== undefined && (!Number.isSafeInteger(first) || first < 1)) throw unavailable();
  const since =
    first === undefined && member.state === "active" && member.joined_at
      ? new Date(member.joined_at)
      : undefined;
  return { first: first ?? 1, since };
}

export function sameAdmission(member: Member, row: Pick<Job, "kind" | "occurredAt" | "version">) {
  if (row.kind === "approval" || row.kind === "waitlist_promoted") {
    const window = decisionWindow(member);
    if (!window || row.version < window.first) return false;
    if (row.kind === "approval") return !window.since || row.occurredAt >= window.since;
  }
  if (row.kind === "waitlist_promoted")
    return (
      member.role === "member" &&
      !!member.joined_at &&
      Date.parse(member.joined_at) === row.occurredAt.getTime()
    );
  if (row.kind !== "event_change" && row.kind !== "announcement") return true;
  return !member.joined_at || Date.parse(member.joined_at) <= row.occurredAt.getTime();
}

export async function access(
  sources: NotifySources,
  userId: string,
  eventId: string,
): Promise<Viewer> {
  try {
    const status = await eventStatus(sources, eventId);
    if (status !== "published" && status !== "cancelled") return { status: "expired" };
    const member = await memberOf(sources, userId, eventId);
    if (!member) return { status: "forbidden" };
    if (status === "cancelled")
      return cancellationRecipient(member, eventId) ? { status, member } : { status: "forbidden" };
    if (member.state !== "active") return { status: "inactive", member };
    const joinedAt = member.joined_at ? new Date(member.joined_at) : undefined;
    if (joinedAt && !Number.isFinite(joinedAt.getTime())) throw unavailable();
    return { status: "active", member, joinedAt };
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
    if (row.kind === "approval" || row.kind === "waitlist_promoted")
      return { available: row.eventId === row.targetId };
    if (
      (row.kind === "event_change" || row.kind === "event_cancelled") &&
      row.eventId !== row.targetId
    )
      return { available: false };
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
  const viewer = await access(sources, row.recipientId, row.eventId);
  if (viewer.status === "expired") return expired();
  if (viewer.status === "forbidden" || (viewer.status === "inactive" && row.kind !== "approval")) {
    return { status: "forbidden" as const, message: "你目前无权查看这项内容，请联系主办方。" };
  }
  if ((viewer.status === "cancelled") !== (row.kind === "event_cancelled")) return expired();
  if ("member" in viewer && !sameAdmission(viewer.member, row)) return expired();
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
