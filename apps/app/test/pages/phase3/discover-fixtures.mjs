import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  ChangeEventNeed,
  CreateEventNeed,
  DiscoveryFeed,
  DiscoveryReaction,
  EventNeed,
  matchPersonCard,
  ExposurePreferences,
  OwnNeeds,
  PersonDetail,
  PlanetPeople,
  planetPath,
  ProfileCandidate,
  ProfileData,
  SetExposurePreferences,
  StopEventNeed,
} from "@jiaoji/schema";
import { read, scene } from "../../../../api/test/member-home-samples.ts";
import { reviewReason } from "../../../../../services/match/src/discovery/delivery.ts";
import { judgePair } from "../../../../../services/match/src/evidence/index.ts";
import { planDiscovery } from "../../../../../services/match/src/layout/index.ts";
import { defaultVisibility } from "../../../../../services/match/src/needs/access.ts";
import { eventId } from "../fixtures.mjs";
import { fixtureFor, origin } from "./backend.mjs";
import { eventFor } from "./events.mjs";
import * as requests from "./discover-requests.mjs";
import { accountFor, profileFor } from "./profiles.mjs";

const events = "/api/events/" + eventId;
const root = "/api/match/events/" + eventId;
const exposure = "/api/match/exposure";
const target = accountFor("rich").id;
const personPath = "/api/match/people/" + target;
const teamId = "8b09ed3d-a554-4685-a536-cf60bc7ec21e";
const requestText = "想找人帮我看路径草图，找出容易走错的路口。";
export const otherNeed = "想给纸桥的折法画一份分步图。";
const gaps = ["电路焊接", "标出容易走错的路口"];

// 两名虚构成员手填的发布内容。头像和插图走现有本场图片权限路径。
function handWritten(mine) {
  const profile = mine ? profileFor("simple", "owner") : profileFor("rich", "event");
  const offer = profile.facts.find((item) => item.role === "offer");
  offer.text = offer.data.description = mine
    ? "我可以把纸桥的折法画成分步图，帮你试折。"
    : "我可以帮你看路径草图，标出容易走错的路口。";
  if (mine) {
    const interest = profileFor("rich", "owner").facts.find((item) => item.role === "interest");
    interest.id = "f_RAVERDAY";
    interest.data.tags = ["折纸", "手绘"];
    interest.text = interest.data.tags.join("、");
    profile.facts.push(interest);
    profile.layout.blocks.splice(1, 0, { id: "b_MAPDAY", type: "about", factIds: [interest.id] });
  } else {
    profile.owner.avatar.src += "?event_id=" + eventId;
    profile.facts.find((item) => item.data.image).data.image.src += "?event_id=" + eventId;
  }
  return ProfileData.parse(profile);
}

function evidence(profile, user_id, items) {
  const rank = profile.facts.map(({ id, role, block, text }) => ({ id, role, block, text }));
  const visible = items.filter((item) => item.visibility === "members");
  return {
    profile: ProfileCandidate.parse({
      user_id,
      pub_no: profile.meta.publishedNo,
      rank,
      cite: rank,
    }),
    needs: { rank: items, cite: visible, hasPrivate: items.length > visible.length },
  };
}

function match(state, direction, intent) {
  if (state.test.event.home.ended) return { kind: "review", reason: reviewReason };
  const items = state.needs.items.filter(
    (item) => item.status === "active" && (!direction || direction === item.id),
  );
  const visibility =
    state.private || state.test.event.home.template_id === "forum"
      ? "recommendation_only"
      : "members";
  const need = { id: randomUUID(), version: 1, text: otherNeed, category: null, visibility };
  const viewer = evidence(state.mine, state.test.member["/api/me"].id, items);
  const candidate = evidence(state.peer, target, [need]);
  return judgePair({ eventId, viewer, candidate, intent }).card;
}

function source(home, kind) {
  return {
    activity_id: home.slots.find((slot) => slot.kind === kind).activity.activity_id,
    target_id: randomUUID(),
    source_version: "1",
    actions: ["view"],
  };
}

function mixedCards(home) {
  const project = {
    ...source(home, "board"),
    kind: "project",
    title: "会振动的斑马线提醒器",
    summary: "过街前，手环用两次短振提醒你停下。",
    team_name: "街角小队",
    author_id: null,
    gaps: ["户外试走"],
    placements: [],
  };
  if (home.ended) return [project];
  return [
    project,
    {
      ...source(home, "team"),
      kind: "team",
      title: "声音拼图",
      recruiting: "给桥下的口袋公园做一张声音地图。",
      gaps: ["现场录音"],
      remaining: 1,
    },
    {
      ...home.schedule.current,
      kind: "session",
      source_version: "1",
      when: "current",
      actions: ["view"],
    },
    {
      ...source(home, "tasks"),
      kind: "task",
      title: "交换原型",
      description: "请邻桌体验一次你的作品，记下一个改进建议。",
      verify: "self",
      actions: ["complete"],
    },
  ];
}

function teams(test, board) {
  const { id, display_name } = test.member["/api/me"];
  const team = {
    id: teamId,
    name: "口袋地图队",
    recruiting: "给河岸步道做一套随身导览。",
    gaps,
    remaining: 1,
    recruitment_open: true,
    leader_id: id,
    members: [{ user_id: id, display_name }],
  };
  const data = { teams: [team], my_team_id: teamId, applied: [] };
  const config = { max_size: 2, closes_at: null };
  const item = {
    id: board,
    kind: "team",
    title: "组队",
    open: true,
    version: 1,
    links: {},
    config,
    data,
  };
  return { role: "member", participant: true, onsite: false, items: [item] };
}

async function forumEvent() {
  const base = await eventFor(2);
  const { event, member, sources } = scene("forum");
  event.id = member.event_id = eventId;
  event.info.title = "河岸设计论坛";
  event.current_phase = event.phases.find(
    (phase) =>
      (!phase.starts_at || phase.starts_at <= event.as_of) &&
      (!phase.until || phase.until > event.as_of),
  ).id;
  event.next_phase_at =
    event.phases.find((phase) => phase.id === event.current_phase).until ?? null;
  sources.profiles.home = async () => ({ state: "published" });
  base.home = await read(sources, "", eventId);
  base.member.info = event.info;
  return base;
}

async function initialNeeds(home) {
  const context = async () => ({ context: { id: eventId, profile: { kind: home.template_id } } });
  const visibility = await defaultVisibility({ events: { context } }, eventId);
  const item = {
    id: randomUUID(),
    version: 1,
    text: requestText,
    category: null,
    visibility,
    expires_at: null,
    status: home.ended ? "expired" : "active",
  };
  return OwnNeeds.parse({ default_visibility: visibility, writable: !home.ended, items: [item] });
}

export async function discoveryExample(phase = 2) {
  const event = phase === "forum" ? await forumEvent() : await eventFor(phase);
  const { home } = event;
  const test = fixtureFor(event, "simple");
  const mine = handWritten(true);
  const peer = handWritten(false);
  if (home.profile.state === "published") {
    test.kind = "rich"; // 让本机图片接口同时提供同场成员的两张虚构插图。
    test.member[test.pagePath].profile = mine;
    requests.grantMatch(test);
  }
  const needs = await initialNeeds(home);
  const board = home.slots.find((slot) => slot.kind === "team")?.activity;
  if (board && !home.ended) {
    board.can_find_teammates = true;
    board.remaining = 1;
    test.member[events + "/activities"] = teams(test, board.activity_id);
  }
  test.member[exposure] = { quiet: false, max_intros_today: null, time_zone: "UTC" };
  test.member[root + "/needs"] = needs;
  return {
    test,
    peer,
    mine,
    needs,
    teamId,
    board: board?.activity_id,
    records: new Map(),
    cards: phase === 2 || phase === 4 ? mixedCards(home) : [],
    reactions: [],
    mailReads: 0,
    sent: [],
    edits: [],
    checks: [],
    queries: [],
    failures: [],
    errors: [],
  };
}

function personFor(state, card) {
  if (!card || state.revoked || state.dismissed || state.paused) return [];
  const { kind, reason } = card;
  assert(reason.trim() && reason.length <= 30, "本轮虚构推荐的原文必须在 30 字以内");
  const id = target;
  const recommendation_id = randomUUID();
  const { displayName: name, handle } = state.peer.owner;
  const brief = { id, name, handle, recommendation_id, reason };
  const facts = state.peer.facts.map(({ id, role, block, text }) => ({ id, role, block, text }));
  const { home } = state.test.event;
  const visible = !home.ended && !state.private && home.template_id !== "forum";
  const display = matchPersonCard(state.peer, visible ? [otherNeed] : []);
  const detail = PersonDetail.parse({ brief, facts, page: state.peer, card: display });
  state.records.set(recommendation_id, detail);
  return [{ id, display_name: name, kind, reason, recommendation_id, card: display }];
}

function feed(state, team, params) {
  const { home } = state.test.event;
  assert.equal(home.profile.state, "published");
  assert(!team || !home.ended);
  const entry = requests.filtersFor(params, team);
  const { direction, gap } = entry;
  const intent = team ? (gap === null ? gaps.join("、") : gaps[gap]) : undefined;
  if (team) assert(intent);
  if (direction && direction !== "interest")
    assert(state.needs.items.some((item) => item.id === direction && item.status === "active"));
  state.queries.push(entry);
  const people = personFor(state, match(state, direction, intent));
  const items = team
    ? people.map((person) => ({ kind: "person", person }))
    : planDiscovery(home, state.cards).fill(people);
  return DiscoveryFeed.parse({
    event_id: eventId,
    phase_id: home.current_phase,
    phase_version: home.phase_version,
    ended: home.ended,
    paused: !!state.paused,
    items,
  });
}

function failure(state, status, code, message) {
  state.failures.push(status);
  return { error: { code, message } };
}

function detailFor(state, query) {
  const id = query.get("recommendation_id");
  assert.deepEqual(
    [...query],
    [
      ["event_id", eventId],
      ["recommendation_id", id],
    ],
  );
  assert(state.records.has(id));
  state.checks.push(id);
  state.approvedRecommendation = undefined;
  if (state.checkUnavailable || state.revoked) state.topic = undefined;
  if (state.checkUnavailable) return failure(state, 503, "unavailable", "核对服务暂时不可用");
  if (state.revoked)
    return failure(state, 404, "not_found", "当前找人记录已失效，请回到活动重新找人");
  state.approvedRecommendation = id;
  return state.records.get(id);
}

function readApi(state, url) {
  const { pathname: path, searchParams: params } = url;
  const contact = requests.readContacts(state, url, target);
  if (contact) return contact;
  if (path === "/api" + planetPath(eventId)) {
    const { home } = state.test.event;
    assert(state.expectPlanet && !params.size && !state.sent.length && !state.reactions.length);
    assert(!home.ended && home.profile.state === "published" && home.assistants?.people);
    assert(
      state.test.member["/api/events"].joined.some(
        (row) => row.id === eventId && row.state === "active",
      ),
    );
    return PlanetPeople.parse({ event_id: eventId, visible: false, paused: false, items: [] });
  }
  if (state.absent && path === events + "/home")
    return failure(state, 404, "not_found", "活动不存在或尚未入场");
  if (path === root + "/discover") {
    if (state.denied) return failure(state, 403, "forbidden", "请先加入这场活动");
    return feed(state, false, params);
  }
  if (path === root + "/teams/" + state.board + "/" + teamId + "/people")
    return feed(state, true, params);
  if (path === personPath) return detailFor(state, params);
}

function changeNeed(state, method, path, body) {
  assert(state.needs.writable);
  const { items } = state.needs;
  const base = root + "/needs";
  state.edits.push({ method, path, body });
  if (path === base) {
    assert.equal(method, "POST");
    const { request_id, ...fields } = CreateEventNeed.parse(body);
    assert(request_id);
    const row = EventNeed.parse({ ...fields, id: randomUUID(), version: 1, status: "active" });
    items.push(row);
    return row;
  }
  const stop = path.endsWith("/stop");
  const item = items.find((item) => base + "/" + item.id + (stop ? "/stop" : "") === path);
  assert.equal(item?.status, "active");
  assert.equal(method, stop ? "POST" : "PATCH");
  const change = (stop ? StopEventNeed : ChangeEventNeed).parse(body);
  assert.equal(change.version, item.version);
  const patch = stop ? { status: "stopped" } : change;
  return Object.assign(item, EventNeed.parse({ ...item, ...patch, version: item.version + 1 }));
}

function writeApi(state, method, path, body) {
  if (requests.applicationPaths.includes(path))
    return requests.applicationWrite(state, method, path, body);
  if (path === exposure) {
    assert.equal(method, "PUT");
    const fields = SetExposurePreferences.parse(body);
    return (state.test.member[exposure] = ExposurePreferences.parse({
      ...fields,
      time_zone: "UTC",
    }));
  }
  if (path.startsWith(root + "/needs")) return changeNeed(state, method, path, body);
  if (path.startsWith(root + "/recommendations/")) {
    assert(!state.test.event.home.ended);
    const id = path.split("/").at(-2);
    assert.equal(method, "POST");
    assert.equal(path, root + "/recommendations/" + id + "/reaction");
    assert(state.records.has(id));
    const result = DiscoveryReaction.parse(body);
    state.reactions.push({ id, ...result });
    state.dismissed = result.reaction !== "interested";
    return result;
  }
}

export async function wireDiscovery(page, state) {
  await page.route(origin + "/api/**", async (route) => {
    try {
      const request = route.request();
      const url = new URL(request.url());
      const method = request.method();
      const json =
        method === "GET"
          ? readApi(state, url)
          : writeApi(state, method, url.pathname, request.postDataJSON());
      if (!json) return await route.fallback();
      const status = json.error ? state.failures.at(-1) : 200;
      await route.fulfill({ json, status, headers: { "cache-control": "private, no-store" } });
    } catch (error) {
      state.errors.push(error);
      await route.abort();
    }
  });
}
