export const eventId = "234a7cc0-9c7f-4692-b6e0-5e6f89e75a8e";
export const activityId = "8dfc075d-30b5-4d3d-a5ac-3e2b78853aae";
export const requestId = "82687098-146a-4226-a91b-7d15d9d1e297";
// 固定虚构数据。服务端邀请页与浏览器读取同一份活动，不接触开发数据库、账号或模型。
export const date = "2031-01-18T02:15:00.000Z";
export const info = {
  title: "河岸创作夜",
  subtitle: "让初来的人找到河岸",
  keywords: ["设计", "地图"],
  description: "和新朋友一起做一张步行地图。",
  starts_at: "2031-01-18T00:00:00.000Z",
  ends_at: "2031-01-18T10:00:00.000Z",
  location: "创作工坊",
  organizer_name: "河岸工作室",
  capacity: 100,
  fee: "免费",
  highlights: [{ title: "沿河散步", text: "记录三个路口" }],
  agenda: [{ time: "10:00", title: "绘图" }],
  notes: ["请带一支笔"],
};
export const invite = {
  code: "MAP234",
  join_policy: "approval",
  people_visibility: "members",
  announcement: "东门集合",
  settings: { plaza: { enabled: false, posting: "members" }, album: { enabled: false } },
  registration: "open",
  join_deadline: null,
  info,
  full: false,
  viewer: { role: null, duties: [], state: null, event_id: null },
};
export const owned = {
  ...invite,
  id: eventId,
  status: "published",
  kind: "hackathon",
  audience: "地图爱好者",
  registration_paused: false,
  member_count: 18,
  pending_count: 2,
  is_owner: true,
};
const joined = {
  ...info,
  id: owned.id,
  status: "published",
  code: invite.code,
  role: "member",
  state: "active",
  member_count: 18,
};
export const me = {
  id: "bfd3c668-59d0-4958-bf7c-84ed15b7c99a",
  handle: "linhe",
  display_name: "林禾",
  status: "active",
  created_at: date,
  providers: [],
  has_avatar: false,
  avatar_version: null,
  public_page: false,
  share_path: null,
  profile_published_at: null,
};
const guest = {
  ...me,
  id: "36111331-5181-4e6b-8257-19ed5c18a5fc",
  handle: "shiori",
  display_name: "知遥",
  public_page: true,
  published_at: date,
  is_owner: false,
  contacts: [],
};
const fact = {
  id: "f_aBcDeFGh",
  role: "identity",
  block: "cover",
  text: "用地图记录街巷",
  data: { headline: "用地图记录街巷", greeting: "你好" },
  status: "confirmed",
  source: { kind: "user_edit" },
  audience: "public",
  aiUse: ["build"],
  eventId: null,
  rev: 1,
};
const cover = { id: "b_ABCDEF", type: "cover", factIds: [fact.id], props: {} };
const page = (account) => ({
  schemaVersion: 2,
  owner: { displayName: account.display_name, handle: account.handle },
  scope: "global",
  layout: {
    template: "manual",
    theme: { name: "default", accent: "#5b3df5", cover: "grid" },
    blocks: account === guest ? [cover] : [],
  },
  facts: account === guest ? [fact] : [],
  meta: { updatedAt: date },
});
const checkin = {
  id: activityId,
  kind: "checkin",
  title: "东门签到",
  open: true,
  version: 1,
  links: {},
  config: { item_id: null },
  data: { present: [{ user_id: me.id, at: date, by: "scan" }], expected: 18, checked_in_at: date },
};
const draft = (account) => ({
  owner_id: account.id,
  profile: page(account),
  draft_version: 0,
  stage: "basic",
  stages: [{ id: "basic", label: "关于我" }],
  checklist: { entries: [], done: 0, total: 0, pending: 0 },
  pending: [],
  lens: "global",
  event: { id: owned.id, title: info.title },
  published_no: account.profile_published_at ? 1 : null,
});
const incoming = {
  id: requestId,
  requesterName: "知遥",
  requesterHandle: guest.handle,
  status: "pending",
  message: "一起画路线图吗？",
  createdAt: date,
  avatar_url: null,
};
const registration = {
  name: "",
  return_to: "/events",
  policy_versions: { terms: "t1", privacy: "p1", match: "m1" },
};

export const members = Array.from({ length: 20 }, (_, index) => ({
  user_id: "ec4d51c4-697e-4b96-86a2-" + String(index + 1).padStart(12, "0"),
  display_name: "体验者" + String(index + 1).padStart(2, "0"),
  has_profile: false,
  role: "member",
  duties: [],
  state: index < 18 ? "active" : "pending",
  joined_at: index < 18 ? date : null,
}));

function assistantPages() {
  return {
    ["/assistants/events/" + eventId]: {
      event_id: eventId,
      capabilities: [],
      assistants: [
        {
          name: "活动小助手",
          instructions: "",
          capabilities: [],
          enabled: false,
          version: 0,
          preset: "people",
          audience: "member",
        },
      ],
    },
  };
}

function organizerPages() {
  const root = "/events/" + eventId;
  const empty = { items: [], next_cursor: null };
  return {
    [root + "/updates"]: null,
    [root + "/activities/" + activityId + "/people"]: { items: members.slice(0, 18) },
    [root + "/content-reports"]: empty,
    [root + "/activities/content-reports"]: empty,
    [root + "/setup"]: {
      state: "ready",
      template_id: "hackathon",
      created: true,
      issues: [],
      activities: [checkin],
    },
    [root + "/phases"]: {
      event_id: eventId,
      template_id: "hackathon",
      time_zone: "Asia/Shanghai",
      revision: 1,
      profile_version: 1,
      legacy: true,
      manual_phase: null,
      next_at: null,
      current_phase: "making",
      in_gap: false,
      ended: false,
      phases: [{ id: "making", label: "一起动手", goal: "找到能一起解决问题的人" }],
    },
    ...assistantPages(),
  };
}

export function consentSample(account) {
  return { owner_id: account.id, consents: [], policy_versions: { match: "m1" } };
}

export const reusablePath = (event) => "/events/" + event + "/roster/form/mine/reusable";

// 切换账号或活动后重新从当前会话核对，不复用上一页的报名答复。
export function reusableAnswers(data, path, prefix = "") {
  const draft = data[prefix + "/me/profile/draft"];
  const event = draft?.event?.id;
  if (!event || path !== reusablePath(event)) return;
  const account = data[prefix + "/account/me"];
  if (account?.status !== "active" || !account.id) return;
  if (account.id !== draft.owner_id || account.id !== data[prefix + "/me"]?.id) return;
  const member = data[prefix + "/events"]?.joined?.find((row) => row.id === event);
  if (member?.state !== "active") return;
  return { user_id: account.id, current: {}, previous: {} };
}

export function profileSession(account) {
  return {
    "/account/me": account,
    "/account/consents": consentSample(account),
    "/me": account,
    "/me/contact-qrs/settings": { user_id: account.id, items: [] },
    "/me/contacts": { items: [] },
    "/me/profile/draft": draft(account),
    "/me/profile/first-step": {
      next: "interview",
      prompt: "从本人说过的经历切入。",
      state: account.profile_published_at ? "published" : "draft",
      draft_version: 0,
      display_name: account.display_name,
      material_ids: [],
      materials: [],
      materials_unavailable: false,
      offer: null,
      interest: null,
      evidence: [],
    },
  };
}

function profilePages() {
  const profile = { ...page(guest), meta: { view: "event", publishedNo: 1, updatedAt: date } };
  return {
    "/profiles/shiori": guest,
    "/profiles/shiori/page": { viewer: "event", profile },
    "/profiles/shiori/contacts": {
      state: "available",
      viewer_id: me.id,
      peer_id: guest.id,
      event_id: joined.id,
      pub_no: profile.meta.publishedNo,
      items: [],
    },
    "/profiles/linhe/page": { profile: page(me) },
  };
}

export function examples() {
  return {
    ...organizerPages(),
    "/auth/registration": registration,
    "/auth/register": { id: me.id, display_name: me.display_name, invite: null },
    ...profileSession(me),
    "/events": { organized: [], joined: [joined] },
    "/me/onboarding": { profile: null, updated_at: null },
    ...profilePages(),
    "/contacts/inbox": { incoming: [incoming], outgoing: [], contacts: [] },
    [`/contacts/requests/${requestId}`]: {},
    "/invites/MAP234": invite,
    "/invites/MAP234/join": { state: "pending" },
    "/invites/MAP234/people": { visibility: "members", visible: true, items: [], total: 0 },
    "/roster/lookup": { event_id: eventId, title: info.title, admits: true, methods: [] },
    [`/events/${eventId}/roster/form`]: { form: null },
    [`/events/${eventId}/roster/form/mine`]: { enabled: false, complete: true },
    [`/events/${eventId}`]: owned,
    [`/events/${eventId}/roster`]: {
      admits: true,
      total: 0,
      claimed: 0,
      awaiting: 0,
      methods: [],
      entries: [],
    },
    [`/events/${eventId}/members`]: { items: members },
    [`/events/${eventId}/activities`]: {
      items: [checkin],
      role: "organizer",
      onsite: true,
      participant: true,
    },
    [`/events/${eventId}/activities/${activityId}/code`]: { token: "entry", refresh_in: 60 },
    [`/events/${eventId}/activities/${activityId}/actions`]: checkin,
  };
}
