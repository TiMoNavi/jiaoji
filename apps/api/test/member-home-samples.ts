import { randomUUID } from "node:crypto";
import { buildEventProfile } from "@jiaoji/event/defaults";
import { createApp } from "@jiaoji/server";
import {
  EMPTY_EVENT_INFO,
  eventTemplate,
  MemberHome,
  resolveEventSettings,
  type ActivityHome,
  ActivityHomeModule,
  type ActivityHomeSession,
  type EventTemplateId,
  type Membership,
  type NotificationSummary,
} from "@jiaoji/schema";
import { createMemberHome, type HomeEvent, type HomeSources } from "../src/home";

export const userId = randomUUID();
export const eventId = randomUUID();
export const memberRequest = { event_id: eventId, user_id: userId };
const start = "2031-09-16T01:00:00.000Z";
const end = "2031-09-16T10:00:00.000Z";
const asOf = "2031-09-16T03:00:00.000Z";

export function sampleEvent(template: EventTemplateId): HomeEvent {
  const { phases } = buildEventProfile({
    kind: eventTemplate(template).kind,
    template,
    start,
    end,
    audience: "不应出现在首页的虚构人群",
    capacity: 150,
    version: 1,
  });
  return {
    id: eventId,
    template_id: template,
    time_zone: "Asia/Shanghai",
    as_of: asOf,
    phases,
    phase_version: 5,
    phase_gap: false,
    ended: false,
    current_phase: phases[0]!.id,
    next_phase_at: start,
    info: {
      ...EMPTY_EVENT_INFO,
      title: "河岸创作夜",
      location: "纸桥馆",
      starts_at: start,
      ends_at: end,
      notes: ["不应出现在首页的示例备注"],
    },
    settings: resolveEventSettings({ poster_id: randomUUID() }),
    announcement: "",
  };
}

export function session(title: string, track = "甲厅"): ActivityHomeSession {
  return {
    activity_id: randomUUID(),
    target_id: randomUUID(),
    title,
    track,
    location: "纸桥馆",
    speaker: "林禾",
    starts_at: asOf,
    ends_at: end,
    favorite: false,
  };
}

const extraActions: Partial<
  Record<ActivityHomeModule["kind"], ActivityHomeModule["actions"][number]>
> = {
  checkin: "scan",
  team: "apply",
  board: "submit",
  contest: "vote",
  tasks: "ask_staff",
};

export function field(
  kind: ActivityHomeModule["kind"],
  status: ActivityHomeModule["status"] = "available",
): ActivityHomeModule {
  const actions: ActivityHomeModule["actions"] = [];
  const base = { activity_id: randomUUID(), title: "现场记录", status, actions };
  if (status === "closed") return { ...base, kind };
  actions.push("view");
  const extra = extraActions[kind];
  if (extra && status === "available") actions.push(extra);
  const done = status === "completed";
  switch (kind) {
    case "schedule":
      return { ...base, kind, total: 3, favorites: 1, conflicts: 0 };
    case "checkin":
      return { ...base, kind, checked_in: done, item_id: null };
    case "team":
      return { ...base, kind, joined: done, applied: 0, remaining: 3, can_find_teammates: done };
    case "board":
      return { ...base, kind, submitted: done, by_team: true };
    case "contest":
      return {
        ...base,
        kind,
        remaining: status === "available" ? 1 : 0,
        voted: 0,
        published: status === "readonly",
      };
    case "tasks":
      return { ...base, kind, done: done ? 1 : 0, total: 1 };
    case "lottery":
      return { ...base, kind, eligible: status === "available", won: false };
    default:
      return ActivityHomeModule.parse({ ...base, kind });
  }
}

function sampleMembership(): Membership {
  return { event_id: eventId, role: "member", state: "active", joined_at: start, duties: [] };
}

function activities(): ActivityHome {
  return {
    event_id: eventId,
    as_of: asOf,
    ended: false,
    modules: [],
    schedule: { current: null, next: null, previous: null, upcoming: [] },
  };
}

export function notices(): NotificationSummary {
  return {
    unread_count: 3,
    items: ["集合点改到纸桥馆", "报告改在甲厅"].map((title) => ({
      id: randomUUID(),
      kind: "announcement",
      title,
      occurred_at: asOf,
      read_at: null,
    })),
  };
}

export function scene(template: EventTemplateId = "hackathon") {
  const event = sampleEvent(template);
  const member = sampleMembership();
  const activity = activities();
  const notification = notices();
  const sources: HomeSources = {
    events: { memberHome: async () => ({ event }) },
    signups: { membership: async () => ({ member }) },
    activities: { home: async () => activity },
    notifications: { summary: async () => notification },
    profiles: { home: async () => ({ state: "empty" }) },
    assistants: { matchEnabled: async () => ({ enabled: true, activity: true }) },
    contacts: { pending: async () => ({ count: 2 }) },
  };
  return { event, member, activity, notification, sources };
}

export function visit(
  sources: HomeSources,
  query = "",
  user: string | null = userId,
  id: string = eventId,
) {
  const home = createMemberHome(async () => user, "http://localhost", sources);
  return createApp([home.register]).app.request(`/api/events/${id}/home${query}`);
}

export async function read(sources: HomeSources, query = "", id: string = eventId) {
  const response = await visit(sources, query, userId, id);
  if (response.status !== 200) throw new Error("首页状态 " + response.status);
  return MemberHome.parse(await response.json());
}
