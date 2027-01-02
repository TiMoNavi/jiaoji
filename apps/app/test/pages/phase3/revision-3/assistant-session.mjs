import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { planetPath, skillChartPath, Uuid } from "@jiaoji/schema";
import { eventId } from "../../fixtures.mjs";
import { stage } from "../scenes/stage.mjs";

const reply = (json) => ({ json, headers: { "cache-control": "private, no-store" } });

// 浏览器在发第一句时创建新会话。图表的引用跟着该编号走，不能借用另一会话。
function stream(turn, id) {
  const lines = turn.events.map(({ id: number, type, data }) => {
    const value =
      type === "ui.directive" && data.tool === "ui.show_skills"
        ? { ...data, args: { ...data.args, conversation_id: id } }
        : data;
    return "id: " + number + "\nevent: " + type + "\ndata: " + JSON.stringify(value) + "\n\n";
  });
  return { contentType: "text/event-stream", body: lines.join("") };
}

function showChart(state, body) {
  const { rows, charts } = state.source;
  assert(state.published && state.thread && body.conversation_id === state.thread);
  const index = charts.findIndex((c) => c.kind === body.kind);
  assert(index >= 0 && index + 2 < state.sent);
  const action = rows[index + 2].actions.find((a) => a.tool === "ui.show_skills");
  assert(isDeepStrictEqual(body, { ...action.args, conversation_id: state.thread }));
  state.reads[index]++;
  return reply(charts[index]);
}

function chat(state, { path, method, body }) {
  if (state.thread && path === skillChartPath(state.thread)) {
    assert(method === "POST");
    return showChart(state, body);
  }
  const [, id, action] = path.match(/^\/conversations\/([^/]+)\/(turns|access)$/u) ?? [];
  assert(Uuid.safeParse(id).success && (!state.thread || state.thread === id));
  const module = state.published ? "people" : "activity";
  if (action === "access") {
    assert(method === "GET" && state.thread);
    return reply({
      module,
      user_id: state.source.owner.userId,
      event_id: eventId,
      reviewable: true,
    });
  }
  assert(method === "POST" && body.module === module && body.event_id === eventId);
  assert(state.published || state.sent === 0);
  const turn = state.source.rows[state.sent++];
  assert(turn && turn.question === body.text);
  state.thread = id;
  return stream(turn, id);
}

function detail(state, { path, url }) {
  assert(state.published && state.sent >= 2);
  const shown = state.source.details.find(
    (d) => d.brief.recommendation_id === url.searchParams.get("recommendation_id"),
  );
  assert(
    shown && url.searchParams.get("event_id") === eventId && path.endsWith("/" + shown.brief.id),
  );
  state.opened.add(shown.brief.id);
  return reply(shown);
}

function roster(state, { url }) {
  const { planet } = state.source;
  assert(state.published && state.event.home.assistants.people);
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
  if (path === planetPath(eventId)) return roster(state, input);
  if (path.startsWith("/match/people/")) return detail(state, input);
  if (path === "/contacts/inbox" && url.search) {
    assert(state.published && state.sent >= 2);
    assert(state.source.people.some((p) => p.id === url.searchParams.get("peer_id")));
  }
  const data = state.api.member["/api" + path];
  if (data) return reply(data);
  assert.fail("助手走查没有登记这个接口 " + path);
}

function alignSchedule(home, pitch, published) {
  const { next, current, previous, upcoming = [] } = home.schedule;
  const items = [current, next, previous, ...upcoming].filter(
    (item) => item?.starts_at === pitch.starts_at,
  );
  if (published) assert(next && items.includes(next));
  for (const item of items) Object.assign(item, pitch);
}

export async function assistantSession(source, published) {
  const state = await stage([published ? 2 : 1]);
  const { home } = state.event;
  const me = state.api.member["/api/me"];
  assert(me.id === source.owner.userId && !!me.profile_published_at === published);
  assert(home.assistants.activity && home.assistants.people === published);
  assert(home.event_id === eventId && !home.ended);
  alignSchedule(home, source.pitch, published);
  if (!published) home.assistants.people_enabled ??= true;
  // 采用虚构资料里没有上传照片的本人，界面回落到自带的卡通头像。
  for (const key of ["/api/me", "/api/account/me"]) {
    Object.assign(state.api.member[key], { has_avatar: false, avatar_version: null });
  }
  Object.assign(state, {
    source,
    published,
    sent: 0,
    reads: [0, 0, 0],
    opened: new Set(),
    recordedAI: true,
    planet: true,
  });
  state.respond = (input) => respond(state, input);
  return state;
}
