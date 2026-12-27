import assert from "node:assert/strict";
import { eventId } from "../../fixtures.mjs";
import { establish, meetingState } from "../meeting-data.mjs";

const match = "/match/events/" + eventId;
const details = "/match/people/";

function lookup(state, input) {
  const { data } = state;
  const id = input.url.searchParams.get("recommendation_id");
  assert.equal(input.url.searchParams.get("event_id"), eventId);
  const detail = data.details.get(id);
  assert(detail && input.path === details + detail.brief.id && state.shown.has(id));
  state.lookups.push(id);
  return { json: detail };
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
  if (method === "GET" && path === match + "/discover") {
    assert.equal(input.url.search, "");
    for (const item of cards) state.shown.add(item.recommendation_id);
    return { json: state.data.feed };
  }
  if (method === "GET" && path.startsWith(details)) return lookup(state, input);
  if (method === "POST" && path.startsWith(match + "/recommendations/"))
    return proposal(state, input);
  if (method === "POST" && path.endsWith("/turns"))
    for (const person of chat.actions[0].args.people) state.shown.add(person.recommendation_id);
  return original(input);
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
  state.respond = (input) => respond(state, original, input);
  return state;
}
