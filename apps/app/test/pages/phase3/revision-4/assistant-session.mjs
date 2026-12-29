import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { planetPath, skillChartPath, Uuid } from "@jiaoji/schema";
import { eventId } from "../../fixtures.mjs";
import { stage } from "../scenes/stage.mjs";

const headers = { "cache-control": "private, no-store" };
const reply = (json) => ({ json, headers });

// 浏览器自己开一段对话。仅把图表引用的会话编号换成这条，保留原事件顺序、正文和复核标记。
function stream(turn, thread) {
  const lines = turn.events.map(({ id, type, data }) => {
    const action = type === "ui.directive" && data.tool === "ui.show_skills";
    const value = action ? { ...data, args: { ...data.args, conversation_id: thread } } : data;
    return "id: " + id + "\nevent: " + type + "\ndata: " + JSON.stringify(value) + "\n\n";
  });
  return { contentType: "text/event-stream", headers, body: lines.join("") };
}

function showChart(state, { method, body }) {
  const { thread, source, sent } = state;
  assert(thread && method === "POST" && body.conversation_id === thread);
  const index = source.charts.findIndex((chart) => chart.kind === body.kind);
  assert(index >= 0 && index + 1 < sent);
  const [{ args }] = source.rows[index + 1].actions;
  assert(isDeepStrictEqual(body, { ...args, conversation_id: thread }));
  state.reads[index]++;
  return reply(source.charts[index]);
}

function chat(state, input) {
  const { path, method, body } = input;
  if (state.thread && path === skillChartPath(state.thread)) return showChart(state, input);
  const [, thread, action] = path.match(/^\/conversations\/([^/]+)\/(turns|access)$/u) ?? [];
  assert(Uuid.safeParse(thread).success && (!state.thread || thread === state.thread));
  if (action === "access") {
    assert(method === "GET" && state.thread);
    return reply({
      module: "people",
      user_id: state.source.owner.userId,
      event_id: eventId,
      reviewable: true,
    });
  }
  assert(method === "POST" && body.module === "people" && body.event_id === eventId);
  const turn = state.source.rows[state.sent];
  assert(turn && turn.question === body.text);
  state.thread = thread;
  state.sent++;
  return stream(turn, thread);
}

function roster({ planet }, url) {
  if (!url.search) return reply(planet);
  const ids = url.searchParams.get("review").split(",");
  const items = planet.items.filter((p) => ids.includes(p.recommendation_id));
  assert(items.length === ids.length && items.length > 0);
  return reply({ ...planet, items });
}

function respond(state, input) {
  const { path, method, role, url } = input;
  assert(role === "member");
  if (path.startsWith("/conversations/")) return chat(state, input);
  assert(method === "GET");
  if (path === planetPath(eventId)) return roster(state.source, url);
  const data = state.api.member["/api" + path];
  assert(data && !url.search, "助手走查出现未登记的接口");
  return reply(data);
}

export async function assistantSession(source) {
  const state = await stage([2]);
  const { home } = state.event;
  assert(home.assistants.people && home.event_id === eventId && !home.ended);
  assert(state.api.member["/api/me"].profile_published_at);
  for (const key of ["/api/me", "/api/account/me"]) {
    const account = state.api.member[key];
    assert(account.id === source.owner.userId);
    Object.assign(account, { has_avatar: false, avatar_version: null });
  }
  Object.assign(state, {
    source,
    sent: 0,
    reads: source.charts.map(() => 0),
    recordedAI: true,
    planet: true,
  });
  state.respond = (input) => respond(state, input);
  return state;
}
// 只看本次点发送到页面显示答复之间的真实请求。首问前还没有可复核的会话。
export function verifyAccess(state, start, index) {
  const path = "/conversations/" + state.thread;
  const calls = state.calls.slice(start).filter((c) => /\/(access|turns)$/u.test(c.path));
  const turn = calls.findIndex((c) => c.method === "POST" && c.path === path + "/turns");
  assert(turn >= 0 && state.sent === index + 1);
  assert(calls.every((c, i) => i === turn || (c.method === "GET" && c.path === path + "/access")));
  if (index > 0) assert(turn > 0, "追问前没有核对本段对话权限");
  assert(turn < calls.length - 1, "这轮答复显示前没有核对本段对话权限");
}
