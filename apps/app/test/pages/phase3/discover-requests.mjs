import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { DiscoveryQuery, TeamSearch, Uuid } from "@jiaoji/schema";
import { eventId } from "../fixtures.mjs";
import { contactPath, eventContacts } from "./meeting-contacts.mjs";
import { drafts, topics, topicExample } from "./discover-topics.mjs";

export const postbox = "/api/contacts/requests";
export const applicationPaths = [postbox, drafts, topics];

export function filtersFor(params, team) {
  assert.equal(params.size, new Set(params.keys()).size, "筛选参数不能重复");
  const data = Object.fromEntries(params);
  (team ? TeamSearch : DiscoveryQuery).parse(data);
  return {
    team,
    gap: params.get("gap"),
    direction: params.get("direction"),
    checked_in: params.get("checked_in"),
    unteamed: params.get("unteamed"),
  };
}

function requestsFor(state, params) {
  assert.deepEqual(
    [...params],
    [
      ["event_id", eventId],
      ["include_friends", "1"],
    ],
  );
  assert.equal(state.test.event.home.profile.state, "published");
  assert(!state.test.event.home.ended);
  state.mailReads++;
  const outgoing = state.sent.map((item) => ({
    id: item.id,
    targetId: item.target_id,
    event_id: eventId,
    status: "pending",
  }));
  return { incoming: [], outgoing, connected: [] };
}

export function readContacts(state, url, target) {
  const { home } = state.test.event;
  if (url.pathname === postbox) return requestsFor(state, url.searchParams);
  if (url.pathname === "/api/contacts/inbox" && url.searchParams.has("peer_id")) {
    assert.equal(url.search, "?peer_id=" + target);
    assert.equal(home.profile.state, "published");
    const outgoing = state.sent.map((row) => ({
      id: row.id,
      targetId: row.target_id,
      event_id: row.event_id,
      message: row.message,
      recommendation_id: row.recommendation_id,
      status: "pending",
      supplemented: false,
      createdAt: home.as_of,
      targetName: state.peer.owner.displayName,
      targetHandle: state.peer.owner.handle,
      avatar_url: null,
    }));
    return { incoming: [], outgoing, contacts: [] };
  }
  if (url.pathname !== "/api" + contactPath(target)) return;
  assert.equal(url.search, "?event_id=" + eventId);
  assert.equal(home.profile.state, "published");
  assert(state.records.get(state.checks.at(-1))?.brief.id === target);
  if (home.ended) {
    state.failures.push(404);
    return { error: { code: "not_found", message: "联系信息有变化，请重新打开主页。" } };
  }
  assert(!state.revoked && !state.sent.length);
  return eventContacts(url, {
    viewer: state.test.member["/api/me"].id,
    peer: target,
    profile: state.peer,
    state: "available",
  });
}

export function grantMatch(test) {
  const consent = test.member["/api/account/consents"];
  const policyVersion = consent.policy_versions.match;
  consent.consents.push({ purpose: "match", revokedAt: null, policyVersion });
}

function authorizedTopic(state, body) {
  const { home } = state.test.event;
  const { member, pagePath } = state.test;
  const reader = member["/api/account/me"];
  const consent = member["/api/account/consents"];
  assert(reader.status === "active" && reader.id === member["/api/me"].id);
  assert(reader.id === consent.owner_id && reader.handle === state.mine.owner.handle);
  const choices = consent.consents.filter((item) => item.purpose === "match");
  assert(choices.length === 1 && choices[0].revokedAt === null);
  assert.equal(choices[0].policyVersion, consent.policy_versions.match);
  assert(home.event_id === eventId && !home.ended && home.profile.state === "published");
  assert(home.recommend.state === "available" && !state.paused && !state.dismissed);
  assert(!state.checkUnavailable && !state.revoked && !state.denied && !state.absent);
  assert(member["/api/events"].joined.some((row) => row.id === eventId && row.state === "active"));
  const id = state.approvedRecommendation;
  assert(id && id === state.checks.at(-1) && body.recommendation_id === id);
  const detail = state.records.get(id);
  assert(detail && body.target_id === detail.brief.id && reader.id !== detail.brief.id);
  assert.equal(detail.brief.recommendation_id, id);
  assert(
    isDeepStrictEqual(detail.page, state.peer) &&
      isDeepStrictEqual(member[pagePath]?.profile, state.mine),
  );
  const source = { event_id: eventId, recommendation_id: id, target_id: detail.brief.id };
  const need = state.needs.items[0];
  assert(need && !need.expires_at && state.needs.writable);
  return topicExample(source, state.mine, state.peer, need, state.topic);
}

// 离线走查只演练无法起草时的手写路径，成功起草的演示另用真实模型回包。
export function applicationWrite(state, method, path, body) {
  if (path === postbox) return introduced(state, method, body);
  assert.equal(method, "POST");
  assert.equal(state.sent.length, 0);
  const sample = authorizedTopic(state, body);
  if (path === topics) {
    const offered = sample.read(body);
    state.topic = sample;
    return offered;
  }
  assert.equal(path, drafts);
  const error = sample.fail(body);
  state.failures.push(503);
  return error;
}

// 只有明确点过发送才允许写入。

function introduced(state, method, body) {
  assert.equal(method, "POST");
  assert.equal(state.send, true);
  assert(!state.checkUnavailable && !state.revoked && !state.test.event.home.ended);
  const { event_id, request_id, recommendation_id, target_id, message } = body;
  Uuid.parse(request_id);
  assert.equal(event_id, eventId);
  assert.equal(state.checks.at(-1), recommendation_id);
  assert.equal(state.records.get(recommendation_id)?.brief.id, target_id);
  assert(typeof message === "string" && message.trim());
  assert.equal(state.sent.length, 0);
  const id = randomUUID();
  state.sent.push({ ...body, id });
  return { id, status: "pending", already_sent: false };
}
