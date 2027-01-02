import assert from "node:assert/strict";
import { ActivityAction, NotificationPage, SwitchEventPhase } from "@jiaoji/schema";
import { advance, eventPath, key, schedule, stage } from "./stage.mjs";
import { venue } from "./venue.mjs";

const news = eventPath + "/notifications";

export function scanTarget(state) {
  return {
    event: state.event.home.event_id,
    activity: state.ids.checkin,
    t: "fictional2031",
    code: state.event.member.code,
  };
}

function notice(home) {
  const item = {
    id: key(50 + home.phase_version),
    kind: "phase",
    title: "活动已切换时段",
    occurred_at: home.as_of,
    read_at: null,
  };
  home.notifications = { unread_count: 1, items: [item] };
}

function phase(state, body) {
  const { phase_id, revision } = SwitchEventPhase.parse(body);
  const plan = schedule(state);
  assert.equal(revision, plan.revision);
  const index = state.index + 1;
  assert(index >= 1 && index <= 3);
  assert.equal(phase_id, plan.phases[index].id);
  if (index > 1) assert(state.scanned);
  state.manual = phase_id;
  advance(state, index);
  const { home } = state.event;
  // 手动选定后，时段保持到整场结束，签到和提交的开放时间仍由各板块决定。
  home.next_phase_at = home.poster.ends_at;
  home.main.remaining_seconds = (Date.parse(home.next_phase_at) - Date.parse(home.as_of)) / 1000;
  notice(home);
  return { json: schedule(state) };
}

function notifications(state, { method, path }) {
  const { home } = state.event;
  const { notifications } = home;
  const first = notifications.items[0];
  if (path === news && method === "GET") {
    return { json: NotificationPage.parse({ ...notifications, next_cursor: null }) };
  }
  const root = news + "/" + first.id;
  if (path === root + "/open" && method === "GET") {
    const target = {
      event_id: home.event_id,
      kind: first.kind,
      target_id: home.event_id,
      version: home.phase_version,
    };
    return { json: { status: "available", target } };
  }
  if (path === root + "/read" && method === "POST") {
    assert.equal(first.read_at, null);
    first.read_at = home.as_of;
    notifications.unread_count--;
    return { json: {} };
  }
}

function scan(state, body) {
  assert.equal(state.index, 1);
  assert(state.issued && !state.scanned);
  const { action, input } = ActivityAction.parse(body);
  assert.equal(action, "scan");
  assert.deepEqual(input, { token: scanTarget(state).t });
  state.scanned = true;
  const gate = state.gate;
  gate.data = { checked_in_at: state.event.home.as_of, source: "scan" };
  gate.version++;
  return { json: gate };
}

function respond(state, call) {
  const { method, path, role, body } = call;
  const gate = eventPath + "/activities/" + state.gate.id;
  if (role === "host") {
    if (path === eventPath + "/phases/switch" && method === "POST") return phase(state, body);
    if (path === gate + "/code" && method === "GET") {
      assert.equal(state.index, 1);
      state.issued = true;
      return { json: { token: scanTarget(state).t, refresh_in: 60 } };
    }
  }
  if (role !== "member") return;
  if (path === gate + "/actions" && method === "POST") return scan(state, body);
  if (path === eventPath + "/home" && state.index > 0) assert(state.scanned);
  if (path.startsWith(news)) return notifications(state, call);
}

export async function prepare() {
  const state = await stage([0, 1, 2, 3, 4]);
  state.gate = venue(state).checkin;
  state.respond = (call) => respond(state, call);
  return state;
}

export function afterEvent(state) {
  assert.equal(state.index, 3);
  assert(state.scanned);
  state.manual = null;
  advance(state, 4);
  notice(state.event.home);
}
