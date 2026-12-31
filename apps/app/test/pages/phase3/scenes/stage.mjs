import assert from "node:assert/strict";
import {
  EventMember,
  MemberHome,
  MyEvents,
  OwnedEvent,
  PhaseSchedule,
  PublicEvent,
} from "@jiaoji/schema";
import { consentSample, eventId, examples, invite, me, owned } from "../../fixtures.mjs";
import { fixtureFor } from "../backend.mjs";
import { eventFor } from "../events.mjs";

export const eventPath = "/events/" + eventId;
export const invitePath = "/invites/" + invite.code;
// 保留域名只作为浏览器里的示例站名。所有请求都由 browser.mjs 交给 127.0.0.1 或本机虚构接口。
export const site = "https://event.jiaoji.test";
export const manageUrl = site + "/organizer/" + eventId;
export const key = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
export const sample = examples();

function person(index, display_name, handle) {
  return { ...me, id: key(index), display_name, handle };
}
export const accounts = {
  host: person(25, "江岚", "jianglan"),
  leader: person(1, "顾言", "guyan"),
  member: person(2, "林禾", "linhe"),
  judge: person(24, "知遥", "zhiyao"),
  rival: person(26, "向晴", "xiangqing"),
};

function attendees(state) {
  const roles = ["member", "leader", "judge"];
  if (state.rival) roles.push("rival");
  return roles.flatMap((role) => {
    const status = role === "member" ? state.membership : "active";
    if (!status) return [];
    const { id, display_name } = accounts[role];
    return EventMember.parse({
      user_id: id,
      display_name,
      role: "member",
      state: status,
      duties: role === "judge" ? ["judge"] : [],
      joined_at: status === "pending" ? null : state.joinedAt,
      has_profile: false,
    });
  });
}

function managed(state) {
  const { member } = state.event;
  const people = attendees(state);
  return OwnedEvent.parse({
    ...owned,
    ...member,
    audience: "喜欢把创意做成实物的人",
    member_count: people.filter((item) => item.state === "active").length,
    pending_count: people.filter((item) => item.state === "pending").length,
  });
}

export function schedule(state) {
  const { home } = state.event;
  return PhaseSchedule.parse({
    event_id: eventId,
    template_id: home.template_id,
    time_zone: home.time_zone,
    profile_version: 1,
    revision: home.phase_version,
    phases: home.phases,
    legacy: false,
    current_phase: home.current_phase,
    in_gap: false,
    ended: home.ended,
    manual_phase: state.manual,
    next_at: home.next_phase_at,
  });
}

export function setViewer(state, membership) {
  state.membership = membership;
  const { visitor, member } = state.event;
  const viewer =
    membership === "active"
      ? member.viewer
      : { role: membership ? "member" : null, duties: [], state: membership, event_id: null };
  state.api.guest["/api" + invitePath] = PublicEvent.parse({ ...visitor, viewer: null });
  state.api.member["/api" + invitePath] = PublicEvent.parse({ ...visitor, viewer });
  const homePath = "/api" + eventPath + "/home";
  if (membership === "active") state.api.member[homePath] = state.event.home;
  else delete state.api.member[homePath];
}

// 同一场活动的五次快照沿用板块和日程的编号，保留首页聚合器产出的主线和可用动作。
function align(home, ids) {
  const mapped = new Map();
  const counts = new Map();
  for (const slot of home.slots) {
    const { activity, kind } = slot;
    if (!activity) continue;
    // 这组虚构快照的同类入口顺序固定，给每个实例各留一个编号。
    const index = counts.get(kind) ?? 0;
    counts.set(kind, index + 1);
    const key = index ? kind + ":" + index : kind;
    ids[key] ??= activity.activity_id;
    mapped.set(activity.activity_id, ids[key]);
    activity.activity_id = ids[key];
    if (slot.instance_id) slot.instance_id = ids[key];
  }
  for (const action of [home.main.button, ...home.main.steps])
    if (mapped.has(action.activity_id)) action.activity_id = mapped.get(action.activity_id);
  const { current, next, previous, upcoming = [] } = home.schedule;
  for (const item of [current, next, previous, ...upcoming].filter(Boolean)) {
    item.activity_id = mapped.get(item.activity_id) ?? item.activity_id;
    ids[item.title] ??= item.target_id;
    item.target_id = ids[item.title];
  }
  return MemberHome.parse(home);
}

export function advance(state, index) {
  const event = state.events[index];
  const { home } = event;
  assert.equal(home.event_id, eventId);
  assert.deepEqual(home.poster, state.events[0].home.poster, "活动海报不应随时段改变");
  state.event = event;
  state.index = index;
  state.api.event = event;
  setViewer(state, state.membership);
}

export async function stage(positions, membership = "active") {
  const events = {},
    ids = {};
  for (const index of new Set([0, ...positions])) {
    const event = await eventFor(index);
    event.home = align(event.home, ids);
    events[index] = event;
  }
  const api = fixtureFor(events[positions[0]]);
  const state = {
    events,
    api,
    membership,
    manual: null,
    calls: [],
    actors: [],
    joinedAt: events[0].home.as_of,
    activities: () => [],
    ids,
  };
  advance(state, positions[0]);
  return state;
}

function workspace(state, role) {
  const account = accounts[role];
  const hosted = role === "host";
  const event = managed(state);
  const row = { ...event, ...event.info, role: hosted ? "organizer" : "member", state: "active" };
  const events = MyEvents.parse(
    hosted ? { organized: [row], joined: [] } : { organized: [], joined: [row] },
  );
  return {
    "/account/me": account,
    "/me": account,
    "/events": events,
    "/account/consents": consentSample(account),
    "/me/profile/draft": { owner_id: account.id, checklist: { done: 0, total: 3 } },
    "/contacts/inbox": { incoming: [], outgoing: [], contacts: [] },
  };
}

function organizer(state) {
  const event = managed(state);
  const list = state.activities("host");
  const activities = list.map(({ id, kind, title, open, links }) => ({
    id,
    kind,
    title,
    open,
    links,
  }));
  const setup = { created: true, state: "ready", template_id: event.kind, activities, issues: [] };
  const sections = [
    { title: "报名", metrics: [{ label: "已入场", value: String(event.member_count) }] },
  ];
  return {
    [eventPath]: event,
    [eventPath + "/updates"]: null,
    [eventPath + "/setup"]: setup,
    [eventPath + "/members"]: { items: attendees(state) },
    [eventPath + "/roster"]: { ...sample[eventPath + "/roster"], admits: true },
    [eventPath + "/roster/form"]: { form: null },
    [eventPath + "/phases"]: schedule(state),
    [eventPath + "/content-reports"]: { items: [] },
    [eventPath + "/activities/content-reports"]: { items: [] },
    ["/assistants/events/" + eventId]: { event_id: eventId, assistants: [], capabilities: [] },
    ["/reports/events/" + eventId]: { sections, tables: ["报名表"] },
  };
}

export function getPageData(state, role, path) {
  const host = role === "host";
  const inside = role !== "member" || state.membership === "active";
  const inviteData = state.api.member["/api" + invitePath];
  if (path === invitePath) return inviteData;
  if (!inside) return;
  if (path === eventPath + "/home" && !host) return MemberHome.parse(state.event.home);
  if (path === eventPath + "/activities")
    return {
      items: state.activities(role),
      role: host ? "organizer" : "member",
      participant: !host,
      onsite: host,
    };
  if (
    path.startsWith(eventPath + "/") ||
    path === eventPath ||
    path.startsWith("/reports/") ||
    path.startsWith("/assistants/")
  )
    return host ? organizer(state)[path] : undefined;
  return workspace(state, role)[path];
}
