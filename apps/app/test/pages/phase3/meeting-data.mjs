import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  ApplicationSource,
  applicationTopicsPath,
  MemberHome,
  MyHome,
  OwnNeeds,
  PlanetPeople,
  planetPath,
  Uuid,
} from "@jiaoji/schema";
import { consentSample, eventId } from "../fixtures.mjs";
import { recordedProfile } from "./backend.mjs";
import { stage, eventPath, invitePath } from "./scenes/stage.mjs";
import { savedTurn } from "./meeting-evidence.mjs";
import { meetingContacts } from "./meeting-contacts.mjs";
import { feedback, incoming, preview, withCards } from "./meeting-views.mjs";

const root = "/match/events/" + eventId;
const inboxPath = "/contacts/requests";
export const note =
  "你好，我想带一份手环的定位记录来，请你一起看看拐角处的误差。也可以一起改路线图。";
export const mailbox = {
  member: "linhe@exchange.example.test",
  peer: "qiaomu@exchange.example.test",
};

function prepareTeam({ group, owner }) {
  const team = {
    id: group.target_id,
    name: group.title,
    recruiting: group.recruiting,
    gaps: group.gaps,
    remaining: group.remaining,
    recruitment_open: true,
    leader_id: owner.id,
    members: [{ user_id: owner.id, display_name: owner.display_name }],
  };
  const config = { max_size: 1 + team.remaining, closes_at: null };
  const data = { teams: [team], my_team_id: team.id, applied: [] };
  const board = {
    id: group.activity_id,
    title: "活动组队",
    kind: "team",
    open: true,
    version: 1,
    links: {},
    config,
    data,
  };
  return { role: "member", participant: true, onsite: false, items: [board] };
}

function setupHome(state, data) {
  const home = state.event.home;
  for (const feed of [data.feed, data.team]) {
    assert.equal(home.phase_version, feed.phase_version);
    assert.equal(home.current_phase, feed.phase_id);
  }
  assert.equal(home.poster.title, data.checked.event.title);
  const board = home.slots.find((item) => item.kind === "team").activity;
  Object.assign(board, {
    activity_id: data.group.activity_id,
    remaining: data.group.remaining,
    can_find_teammates: true,
  });
  const available = MemberHome.parse(home);
  const draft = state.events[1].home;
  const recommend = { ...draft.recommend, goal: home.recommend.goal };
  Object.assign(
    home,
    MemberHome.parse({ ...home, profile: draft.profile, assistants: draft.assistants, recommend }),
  );
  const needs = OwnNeeds.parse({
    default_visibility: "members",
    writable: true,
    items: data.need.rank.map((item) => ({
      ...item,
      status: "active",
      expires_at: null,
      visibility: "members",
    })),
  });
  return { available, needs, teams: prepareTeam(data) };
}

function accounts({ owner, peer, posted, chat }) {
  const published = MyHome.parse({
    ...owner,
    public_page: true,
    profile_published_at: posted.published_at,
    share_path: "/p/" + owner.handle,
  });
  const candidate = MyHome.parse({
    ...owner,
    id: peer.id,
    handle: peer.handle,
    display_name: peer.name,
    profile_published_at: chat.detail.page.meta.updatedAt,
  });
  return { owner, published, peer: candidate };
}

export function establish(state) {
  const { api, published, data, people } = state;
  const current = published ? people.published : people.owner;
  const draft = published ? data.final : data.checked;
  assert.equal(draft.owner_id, current.id);
  assert.equal(api.member["/api/account/consents"].owner_id, current.id);
  api.member["/api/account/me"] = { ...current, status: "active" };
  api.member["/api/me"] = current;
  api.member["/api/me/profile/draft"] = draft;
  api.member["/api/me/profile/first-step"] = published ? data.finalStep : data.first;
  if (published) {
    Object.assign(state.event.home, state.available);
    api.member[api.pagePath] = data.ownerPage;
    api.guest[api.pagePath] = data.publicPage;
  } else {
    delete api.member[api.pagePath];
    delete api.guest[api.pagePath];
  }
}

function publish(state, { role, body, url }) {
  assert(state.previewed && !state.published && role === "member");
  assert.equal(url.search, "?event_id=" + eventId);
  const { checked, posted, final } = state.data;
  const owner = state.people.owner;
  assert.equal(posted.owner_id, owner.id);
  assert.equal(final.owner_id, owner.id);
  const { request_id } = body;
  assert(Uuid.safeParse(request_id).success);
  assert.deepEqual(body, {
    request_id,
    owner_id: owner.id,
    public_page: posted.public_page,
    draft_version: checked.draft_version,
  });
  // 初次发布且此前没有选择时，沿用服务端的默认推荐授权。
  const consent = state.api.member["/api/account/consents"];
  assert.equal(consent.owner_id, owner.id);
  assert(!consent.consents.some((entry) => entry.purpose === "match"));
  const match = { purpose: "match", revokedAt: null, policyVersion: consent.policy_versions.match };
  state.api.member["/api/account/consents"] = {
    ...consent,
    consents: [...consent.consents, match],
  };
  state.published = true;
  establish(state);
  return {
    json: { ...final, public_page: posted.public_page, public_profile: posted.public_profile },
  };
}

function ownData(state, input) {
  const { role, path, url } = input;
  const { api, data, people, published } = state;
  if (path === "/contacts/inbox") return inbox(state, role, url.search);
  if (path.startsWith("/profiles/") && path.endsWith("/contacts"))
    return meetingContacts(state, input, sharedContact(state, role)[0]);
  if (path === "/me/profile/preview") return preview(state, input);
  if (path === "/match/people/" + people.owner.id) return incoming(state, input);
  if (path === "/events") return api.member["/api/events"];
  if (role === "peer" && path === "/account/me") return { ...people.peer, status: "active" };
  if (path === "/me" || path === "/account/me")
    return role === "peer" ? people.peer : api.member["/api" + path];
  if (role === "peer") {
    const count = data.chat.detail.page.facts.length;
    if (path === "/account/consents") return consentSample(people.peer);
    if (path === "/me/profile/draft")
      return { owner_id: people.peer.id, checklist: { done: count, total: count } };
    if (path === "/profiles/" + people.owner.handle + "/page" && published && state.application)
      return data.publicPage;
    return;
  }
  if (path === eventPath + "/home") return state.event.home;
  if (path === root + "/needs") return state.needs;
  if (path === inboxPath) return pending(state, url);
  if (
    [
      invitePath,
      "/account/consents",
      "/me/profile/draft",
      "/me/profile/first-step",
      "/me/contacts",
      "/me/contact-qrs/settings",
    ].includes(path)
  )
    return api.member["/api" + path];
  if (published && "/api" + path === api.pagePath) return data.ownerPage;
}

function pending({ application, accepted, grant, people, published }, url) {
  assert(published);
  assert.equal(url.search, "?event_id=" + eventId + "&include_friends=1");
  const targetId = people.peer.id;
  const outgoing =
    application && !accepted ? [{ id: grant, event_id: eventId, status: "pending", targetId }] : [];
  return { incoming: [], outgoing, connected: accepted ? [targetId] : [] };
}

function sharedContact(state, role) {
  if (!state.accepted) return [];
  const other = role === "member" ? "peer" : "member";
  const person = other === "peer" ? state.people.peer : state.people.published;
  return [
    {
      grant_id: state.grant,
      user_id: person.id,
      name: person.display_name,
      channels: [{ kind: "email", label: "邮箱", value: mailbox[other] }],
    },
  ];
}

function inbox(state, role, search) {
  const { application, people, accepted, grant } = state;
  if (search)
    assert.equal(search, "?peer_id=" + (role === "peer" ? people.owner.id : people.peer.id));
  const contacts = sharedContact(state, role);
  if (!application) return { incoming: [], outgoing: [], contacts };
  const status = accepted ? "accepted" : "pending";
  const row = {
    id: grant,
    event_id: eventId,
    targetId: people.peer.id,
    message: application.message,
    supplemented: false,
    status,
    avatar_url: null,
    createdAt: state.event.home.as_of,
  };
  const target = {
    ...row,
    targetName: people.peer.display_name,
    targetHandle: people.peer.handle,
    recommendation_id: application.recommendation_id,
  };
  const received = {
    ...row,
    requesterId: people.owner.id,
    requesterName: people.owner.display_name,
    requesterHandle: people.owner.handle,
    profile_url: "/p/" + people.owner.handle,
  };
  return role === "peer"
    ? { incoming: [received], outgoing: [], contacts }
    : { incoming: [], outgoing: [target], contacts };
}

function unavailableTopics(state, { role, body, url }) {
  assert.equal(url.search, "");
  assert(role === "member" && state.published && state.thread && !state.application);
  const { id, recommendation_id } = state.data.peer;
  assert(state.shown.has(recommendation_id) && state.lookups.at(-1) === recommendation_id);
  assert.deepEqual(ApplicationSource.parse(body), {
    event_id: eventId,
    target_id: id,
    recommendation_id,
  });
  // 旧材料只有找人和发布记录，没有双方可用于申请理由的原话授权，禁止起草。
  return {
    status: 409,
    json: { error: { code: "conflict", message: "资料或权限有变化，请重新打开核对。" } },
  };
}

function introduce(state, { role, body }) {
  assert(role === "member" && state.published && state.thread && !state.application);
  const { id, recommendation_id } = state.data.peer;
  assert.equal(state.lookups.at(-1), recommendation_id);
  const { request_id } = body;
  assert(Uuid.safeParse(request_id).success);
  assert.deepEqual(body, {
    request_id,
    event_id: eventId,
    target_id: id,
    message: note,
    recommendation_id,
  });
  state.application = body;
  return { status: 201, json: { id: state.grant, status: "pending", already_sent: false } };
}

function accept(state, { role, body }) {
  assert(role === "peer" && state.application && state.received && !state.accepted);
  assert.deepEqual(body, { decision: "accepted" });
  state.accepted = true;
  return { json: { id: state.grant, status: "accepted" } };
}

// 录制时页面新建对话编号。只允许同一人、同一活动和原问题对应的这一轮，禁止发起第二轮。
function conversation(state, { path, method, body, role }) {
  assert(role === "member" && state.published);
  const [, id, action] = path.match(/^\/conversations\/([^/]+)\/(turns|access)$/) ?? [];
  assert(Uuid.safeParse(id).success);
  if (action === "access") {
    assert(method === "GET" && id === state.thread);
    return {
      json: {
        user_id: state.people.owner.id,
        event_id: eventId,
        module: "people",
        reviewable: true,
      },
    };
  }
  assert(method === "POST" && !state.thread);
  assert(
    body.text === state.data.chat.query && body.module === "people" && body.event_id === eventId,
  );
  state.thread = id;
  state.shown.add(state.data.peer.recommendation_id);
  return savedTurn(state.data.chat, id);
}

function feed(state, list) {
  state.shown.add(list.items.find((item) => item.kind === "person").person.recommendation_id);
  return { json: list };
}

function recommendations(state, { role, path, url }) {
  assert(role === "member" && state.published);
  const { data } = state;
  if (path === planetPath(eventId)) {
    const { home } = state.event;
    assert(!url.search && !home.ended && home.assistants?.people);
    assert(home.event_id === eventId && state.membership === "active");
    // 旧录屏没有名单授权记录，不能拿刷卡或对话的推荐号充当星球名单。
    return {
      json: PlanetPeople.parse({ event_id: eventId, visible: false, paused: false, items: [] }),
    };
  }
  if (path === eventPath + "/activities") return { json: state.teams };
  if (path === root + "/discover" && !url.search) return feed(state, data.feed);
  const { activity_id, target_id } = data.group;
  if (path === root + "/teams/" + activity_id + "/" + target_id + "/people") {
    assert(!url.search || url.search === "?gap=0");
    if (url.search) state.gap = true;
    return feed(state, data.team);
  }
  if (path === "/match/people/" + data.peer.id) {
    const id = url.searchParams.get("recommendation_id");
    assert.equal(url.search, "?event_id=" + eventId + "&recommendation_id=" + id);
    assert(state.shown.has(id) && data.details.has(id));
    state.lookups.push(id);
    return { json: data.details.get(id) };
  }
}

function response(state, input) {
  const { method, path, role } = input;
  assert(["member", "peer"].includes(role));
  if (method === "POST" && path === "/me/profile/publish") return publish(state, input);
  if (method === "POST" && path === applicationTopicsPath) return unavailableTopics(state, input);
  if (path.startsWith("/conversations/")) return conversation(state, input);
  if (method === "POST" && path === inboxPath) return introduce(state, input);
  if (method === "PATCH" && path === inboxPath + "/" + state.grant) return accept(state, input);
  if (path === root + "/meetings/" + state.grant) return feedback(state, input);
  if (method === "GET") {
    const json = ownData(state, input);
    if (json) return { json };
    const result = recommendations(state, input);
    if (result) return result;
  }
  assert.fail("未登记的录制操作 " + role + " " + method + " " + path);
}

export async function meetingState(data) {
  const state = await stage([2, 1]);
  Object.assign(state, setupHome(state, data), {
    data: {
      ...withCards(data),
      checked: recordedProfile(data.owner, data.checked),
      final: recordedProfile(data.owner, data.final),
      posted: recordedProfile(data.owner, data.posted),
    },
    people: accounts(data),
    feedback: "unknown",
    previewed: false,
    grant: randomUUID(),
    published: false,
    accepted: false,
    shown: new Set(),
    lookups: [],
    recordedAI: true,
  });
  establish(state);
  state.respond = (input) => ({
    headers: { "cache-control": "private, no-store" },
    ...response(state, input),
  });
  return state;
}
