import type {
  ACTIVITY_CARD_QUERIES,
  ActivityHome,
  ASSISTANT_INTERNAL,
  CONTACT_INTERNAL,
  EVENT_INTERNAL,
  PROFILE_INTERNAL,
  HomeEvent,
  InternalApi,
  Membership,
  MemberHome,
  NOTIFY_INTERNAL,
  SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { log } from "@jiaoji/service-kit";

type Viewer = { user_id: string; event_id: string };

export type { HomeEvent } from "@jiaoji/schema";

export interface HomeSources {
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "membership">;
  events: Pick<InternalApi<typeof EVENT_INTERNAL>, "memberHome">;
  activities: Pick<InternalApi<typeof ACTIVITY_CARD_QUERIES>, "home">;
  notifications: Pick<InternalApi<typeof NOTIFY_INTERNAL>, "summary">;
  profiles: Pick<InternalApi<typeof PROFILE_INTERNAL>, "home">;
  contacts: Pick<InternalApi<typeof CONTACT_INTERNAL>, "pending">;
  assistants: Pick<InternalApi<typeof ASSISTANT_INTERNAL>, "matchEnabled">;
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

// 首页不等助手内部重试走完，也为没有网络超时的进程内实现设等待上限。
async function assistantsFor(sources: HomeSources, viewer: Viewer, ended: boolean) {
  if (ended) return { enabled: false, activity: false };
  return request("assistants", async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("读取活动助手超时")), 5000);
    });
    try {
      const flags = await Promise.race([
        sources.assistants.matchEnabled({
          ...viewer,
          include_activity: true,
          selected_event: true,
        }),
        deadline,
      ]);
      if (typeof flags?.enabled !== "boolean" || typeof flags.activity !== "boolean")
        throw new Error("缺少活动助手的可用状态");
      return {
        enabled: flags.enabled,
        activity: flags.activity,
        people_enabled: flags.people_enabled,
      };
    } finally {
      clearTimeout(timer);
    }
  });
}

async function sections(sources: HomeSources, viewer: Viewer, event: HomeEvent, track?: string) {
  const phase = event.phases.find((item) => item.id === event.current_phase);
  const inbox = !event.ended && phase?.guide?.button.target === "inbox";
  const [activity, notifications, profile, assistant, pending] = await Promise.all([
    request("activities", () =>
      sources.activities.home({ ...viewer, ...(track ? { track } : {}) }),
    ),
    request("notifications", () => sources.notifications.summary(viewer)),
    request("profiles", () => sources.profiles.home({ user_id: viewer.user_id })),
    assistantsFor(sources, viewer, event.ended),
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
