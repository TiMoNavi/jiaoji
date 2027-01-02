import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PersonDetail, PlanetPeople, Uuid, planetPath } from "@jiaoji/schema";
import { eventId } from "../../fixtures.mjs";
import { establish, meetingState } from "../meeting-data.mjs";
import { samplePhoto, photoResponse } from "./search-portraits.mjs";

const match = "/match/events/" + eventId;
const details = "/match/people/";

const privateResponse = (json) => ({ json, headers: { "cache-control": "private, no-store" } });

function allowed(state, id) {
  const { visible, paused, withdrawn } = state.planet;
  return visible && !paused && !withdrawn.has(id) && !state.skips.includes(id);
}

function issue(state, card) {
  // 星球独立签发推荐号。沿用已核对的同场公开版，不挪用刷卡或对话的编号。
  const source = state.data.details.get(card.recommendation_id);
  assert(source && source.brief.id === card.id && source.brief.name === card.display_name);
  assert(source.page.meta.view === "event" && source.page.meta.publishedNo > 0);
  assert.equal(source.page.owner.displayName, card.display_name);
  assert(!source.contacts);
  const avatar = samplePhoto(source.page);
  assert.equal(avatar?.src, card.card?.avatar?.src);
  const recommendation_id = randomUUID();
  const detail = PersonDetail.parse({
    ...source,
    brief: { ...source.brief, recommendation_id },
  });
  const item = {
    id: card.id,
    display_name: card.display_name,
    recommendation_id,
    ...(avatar && { avatar }),
  };
  state.planet.issued.set(recommendation_id, { item, detail });
  state.shown.add(recommendation_id);
  return item;
}

function review(state, params) {
  assert.deepEqual([...params.keys()], ["review"]);
  const ids = params.get("review").toLowerCase().split(",");
  assert(ids.length <= 24 && ids.length === new Set(ids).size);
  const { issued, reviews } = state.planet;
  for (const id of ids) assert(Uuid.safeParse(id).success && issued.has(id));
  reviews.push(ids);
  return ids.map((id) => issued.get(id).item).filter((item) => allowed(state, item.id));
}

function planet(state, { url }) {
  assert(state.published && state.membership === "active" && state.event.home.assistants.people);
  const { visible, paused } = state.planet;
  let items;
  if (url.searchParams.size) {
    items = review(state, url.searchParams);
  } else {
    state.planet.batches++;
    const cards = state.data.cards.filter((card) => allowed(state, card.id));
    assert.equal(new Set(cards.map((row) => row.id)).size, cards.length);
    items = cards.slice(0, 24).map((row) => issue(state, row));
  }
  return privateResponse(PlanetPeople.parse({ event_id: eventId, visible, paused, items }));
}

function lookup(state, input) {
  const { data } = state;
  const id = input.url.searchParams.get("recommendation_id");
  assert.equal(input.url.searchParams.get("event_id"), eventId);
  const record = state.planet.issued.get(id);
  if (record) {
    assert(allowed(state, record.item.id));
    assert(state.planet.reviews.some((keys) => keys.includes(id)));
  }
  const detail = record?.detail ?? data.details.get(id);
  assert(detail && input.path === details + detail.brief.id && state.shown.has(id));
  state.lookups.push(id);
  return privateResponse(detail);
}

function peerInbox(state, { url }) {
  const id = url.searchParams.get("peer_id");
  assert(Uuid.safeParse(id).success && url.search === "?peer_id=" + id);
  assert(state.published && state.membership === "active" && !state.application);
  assert(!state.planet.withdrawn.has(id));
  const granted = [...state.shown].some((key) => {
    const planet = state.planet.issued.get(key);
    if (planet) return planet.item.id === id && allowed(state, id);
    return state.data.details.get(key)?.brief.id === id;
  });
  assert(granted, "只核对当前已交付成员的好友关系");
  return privateResponse({ incoming: [], outgoing: [], contacts: [], pending_limit: 20 });
}

function proposal(state, { path, body }) {
  const { ask, cards } = state.data;
  const item = cards.find((row) =>
    path.startsWith(match + "/recommendations/" + row.recommendation_id + "/"),
  );
  assert(item && state.shown.has(item.recommendation_id));
  if (path.endsWith("/reaction")) {
    assert.deepEqual(body, { reaction: "skip" });
    state.skips.push(item.id);
    return { json: body };
  }
  assert(path.endsWith("/question") && item.id === cards[0].id);
  assert.deepEqual(body, { ids: [item.id], question: ask.prompt });
  state.cloud++;
  return { json: ask.answer };
}

function respond(state, original, input) {
  const { path, role, method } = input;
  const { cards, chat } = state.data;
  assert.equal(role, "member");
  if (path.startsWith("/avatars/")) return photoResponse(state, input);
  if (method === "GET" && path === match + "/discover") {
    assert.equal(input.url.search, "");
    for (const item of cards) state.shown.add(item.recommendation_id);
    return { json: state.data.feed };
  }
  if (method === "GET" && path === planetPath(eventId)) return planet(state, input);
  if (method === "GET" && path.startsWith(details)) return lookup(state, input);
  if (method === "GET" && path === "/contacts/inbox" && input.url.search)
    return peerInbox(state, input);
  if (method === "POST" && path.startsWith(match + "/recommendations/"))
    return proposal(state, input);
  const response = original(input);
  if (method === "POST" && path.endsWith("/turns") && input.body.text === chat.query) {
    for (const action of chat.actions) {
      if (action.tool !== "ui.show_people") continue;
      for (const person of action.args.people) state.shown.add(person.recommendation_id);
    }
  }
  return response;
}

export async function searchState(data) {
  const state = await meetingState(data);
  // 已发布的虚构账号从活动直接进入，材料来自同一个人的已核对版本。
  state.published = true;
  establish(state);
  const consents = state.api.member["/api/account/consents"];
  consents.consents.push({
    purpose: "match",
    revokedAt: null,
    policyVersion: consents.policy_versions.match,
  });
  const original = state.respond;
  state.skips = [];
  state.cloud = 0;
  state.planet = {
    visible: true,
    paused: false,
    withdrawn: new Set(),
    issued: new Map(),
    batches: 0,
    reviews: [],
  };
  state.respond = (input) => respond(state, original, input);
  return state;
}
