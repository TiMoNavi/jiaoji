import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ApplicationDraftInput, DiscoveryQuery, TeamSearch, Uuid } from "@jiaoji/schema";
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

// 离线走查只演练无法起草时的手写路径，成功起草的演示另用真实模型回包。
export function applicationWrite(state, method, path, body) {
  if (path === postbox) return introduced(state, method, body);
  assert.equal(path, "/api/conversations/drafts/application");
  assert.equal(method, "POST");
  const input = ApplicationDraftInput.parse(body);
  assert.equal(input.event_id, eventId);
  assert.equal(state.records.get(input.recommendation_id)?.brief.id, input.target_id);
  assert.equal(input.recommendation_id, state.checks.at(-1));
  assert.equal(state.sent.length, 0);
  state.drafts.push(input);
  state.failures.push(503);
  return { error: { code: "unavailable", message: "暂时无法起草，请手写申请。" } };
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
