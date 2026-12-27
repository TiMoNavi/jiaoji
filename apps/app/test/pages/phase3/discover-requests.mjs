import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DiscoveryQuery, TeamSearch, Uuid } from "@jiaoji/schema";
import { eventId } from "../fixtures.mjs";

export const postbox = "/api/contacts/requests";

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

export function requestsFor(state, params) {
  assert.deepEqual([...params], [["event_id", eventId]]);
  assert.equal(state.test.event.home.profile.state, "published");
  assert(!state.test.event.home.ended);
  state.mailReads++;
  const outgoing = state.sent.map((item) => ({
    id: item.id,
    targetId: item.target_id,
    event_id: eventId,
    status: "pending",
  }));
  return { incoming: [], outgoing };
}

// 只有明确确认发送的用例才允许这一条写操作。
export function introduced(state, method, body) {
  assert.equal(method, "POST");
  assert.equal(state.send, true);
  assert(!state.checkUnavailable && !state.revoked && !state.test.event.home.ended);
  const { event_id, request_id, recommendation_id, target_id, message } = body;
  Uuid.parse(request_id);
  assert.equal(event_id, eventId);
  assert.equal(state.checks.at(-1), recommendation_id);
  assert.equal(state.records.get(recommendation_id)?.brief.id, target_id);
  assert.equal(typeof message, "string");
  assert.equal(state.sent.length, 0);
  const id = randomUUID();
  state.sent.push({ ...body, id });
  return { id, status: "pending", already_sent: false };
}
