import type {
  ACTIVITY_CARD_QUERIES,
  ActivityHome,
  EventInfo,
  EventSettings,
  EventTemplateId,
  EventPhase,
  InternalApi,
  Membership,
  MemberHome,
  NOTIFY_INTERNAL,
  SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { log } from "@jiaoji/service-kit";

type Viewer = { user_id: string; event_id: string };

export interface HomeEvent {
  id: string;
  info: EventInfo;
  settings: EventSettings;
  announcement: string;
  as_of: string;
  ended: boolean;
  phases: EventPhase[];
  current_phase: string | null;
  phase_version: number;
  phase_gap: boolean;
  next_phase_at: string | null;
  time_zone: string;
  template_id?: EventTemplateId | null;
}

export interface HomeSources {
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "membership">;
  events: { memberHome(input: Viewer): Promise<{ event: HomeEvent | null }> };
  activities: Pick<InternalApi<typeof ACTIVITY_CARD_QUERIES>, "home">;
  notifications: Pick<InternalApi<typeof NOTIFY_INTERNAL>, "summary">;
  profiles: {
    home(input: { user_id: string }): Promise<{ state: "empty" | "draft" | "published" }>;
  };
  contacts: { pending(input: Viewer): Promise<{ count: number }> };
  assistants: { matchEnabled(input: Viewer): Promise<{ enabled: boolean }> };
}

function denied(): never {
  throw new AppError("not_found", "活动不存在或尚未入场");
}

async function request<T>(source: keyof HomeSources, read: () => Promise<T>) {
  try {
    return await read();
  } catch (error) {
    if (
      error instanceof AppError &&
      ["forbidden", "unauthorized", "not_found", "gone"].includes(error.code)
    )
      denied();
    log("warn", "活动首页暂时无法读取一项信息", { source });
    if (source === "events" || source === "signups") {
      throw new AppError("unavailable", "暂时无法核对活动与入场资格，请稍后刷新");
    }
    return null;
  }
}

async function active(sources: HomeSources, viewer: Viewer) {
  const result = await request("signups", () => sources.signups.membership(viewer));
  if (result?.member?.event_id !== viewer.event_id || result.member.state !== "active") denied();
  return result.member;
}

async function published(sources: HomeSources, viewer: Viewer) {
  const result = await request("events", () => sources.events.memberHome(viewer));
  if (result?.event?.id !== viewer.event_id) denied();
  return result.event;
}

function compatible(activity: ActivityHome | null, event: HomeEvent) {
  return activity?.event_id === event.id && activity.ended === event.ended ? activity : null;
}

async function sections(sources: HomeSources, viewer: Viewer, event: HomeEvent, track?: string) {
  const phase = event.phases.find((item) => item.id === event.current_phase);
  const useChat = phase?.guide?.via === "talk" && !event.ended && phase.id !== "after";
  const inbox = phase?.guide?.button.target === "inbox";
  const [activity, notifications, profile, assistant, pending] = await Promise.all([
    request("activities", () =>
      sources.activities.home({ ...viewer, ...(track ? { track } : {}) }),
    ),
    request("notifications", () => sources.notifications.summary(viewer)),
    request("profiles", () => sources.profiles.home({ user_id: viewer.user_id })),
    useChat ? request("assistants", () => sources.assistants.matchEnabled(viewer)) : undefined,
    inbox ? request("contacts", () => sources.contacts.pending(viewer)) : undefined,
  ]);
  const current = compatible(activity, event);
  const issues: MemberHome["issues"] = [];
  if (!current) issues.push("activities");
  if (!notifications) issues.push("notifications");
  if (!profile) issues.push("profiles");
  if (assistant === null) issues.push("assistants");
  if (pending === null) issues.push("contacts");
  return {
    activity: current,
    notifications,
    profile,
    assistant,
    pending,
    issues,
    track: track ?? null,
  };
}

function samePhase(earlier: HomeEvent, later: HomeEvent) {
  return (
    earlier.phase_version === later.phase_version &&
    earlier.current_phase === later.current_phase &&
    earlier.phase_gap === later.phase_gap &&
    earlier.ended === later.ended
  );
}

function sameAdmission(earlier: Membership, later: Membership) {
  return (
    earlier.joined_at === later.joined_at &&
    earlier.role === later.role &&
    earlier.duties.length === later.duties.length &&
    earlier.duties.every((duty) => later.duties.includes(duty))
  );
}

export async function loadHome(sources: HomeSources, viewer: Viewer, track?: string) {
  const member = await active(sources, viewer);
  let event = await published(sources, viewer);
  // 读各板块期间可能跨过时段边界，或失去入场资格。只允许同一轮入场的数据一起返回。
  for (let attempt = 0; attempt < 2; attempt++) {
    const parts = await sections(sources, viewer, event, track);
    const [latest, verified] = await Promise.all([
      published(sources, viewer),
      active(sources, viewer),
    ]);
    if (!sameAdmission(member, verified)) denied();
    if (samePhase(event, latest)) {
      const phase = latest.phases.find((item) => item.id === latest.current_phase);
      return { ...parts, event: latest, member: verified, phase };
    }
    event = latest;
  }
  throw new AppError("version_conflict", "活动阶段已变更，请刷新后再看");
}

export type HomeData = Awaited<ReturnType<typeof loadHome>>;
