import assert from "node:assert/strict";
import {
  ActivityPresetStatus,
  ContentReport,
  ContentReportPage,
  ContentReportQuery,
  EventPost,
  NotificationItem,
  NotificationOpen,
  NotificationPage,
  NotificationSummary,
  PostPage,
  ResolveContentReport,
} from "@jiaoji/schema";
import { fixture as activityFixture, id } from "./activity-fixtures.mjs";
import { fixtureFor } from "./backend.mjs";
import { managementCase } from "./management-fixtures.mjs";

export const names = { post: "广场帖子", team: "队伍招募", project: "项目描述" };
const reasons = { post: "advertising", team: "harassment", project: "personal_data" };
const earlier = (now, minutes) => new Date(Date.parse(now) - minutes * 60000).toISOString();

function makePost(host, reverse) {
  return EventPost.parse({
    id: id(502),
    author: { display_name: "齐帆", role: "member", handle: null },
    kind: "post",
    body: reverse
      ? "三楼工具台有空位，需要借焊笔的伙伴可以来找我。"
      : "今晚只推销付费课程，欢迎排队购买，与本场无关。",
    created_at: earlier(host.test.event.home.as_of, 36),
    edited_at: null,
    images: [],
    pinned: false,
    liked: false,
    like_count: 0,
    comment_count: 0,
    can_pin: true,
    can_edit: false,
    can_delete: true,
  });
}

function activities(host, reverse) {
  const { group, projects: board } = activityFixture(host.test.event.home);
  const team = host.items.find((row) => row.kind === "team");
  group.name = "小桥实验室";
  group.gaps = ["结构设计", "现场演示"];
  group.recruiting = reverse
    ? "拒绝入队的人会被反复催促，直到同意为止。"
    : "欢迎喜欢折纸的人一起调试桥面的承重传感器。";
  group.remaining = team.config.max_size - group.members.length;
  team.data.teams = [group];
  board.links = { teams: team.id };
  const project = {
    id: id(503),
    title: "桥面压力灯",
    summary: reverse
      ? "灯带只显示压力区间，不记录姓名或联系方式。"
      : "试用说明要求大家把姓名、住址和联系方式写到公开展板上。",
    gaps: ["灯光调试"],
    url: "",
    by: group.name,
    team_id: group.id,
    members: group.members,
    updated_at: earlier(host.test.event.home.as_of, 30),
    mine: false,
  };
  board.data.entries = [project];
  host.items.push(board);
  host.setup.activities = ActivityPresetStatus.parse({
    created: true,
    activities: host.items,
    issues: [],
  }).activities;
  return { group, team, board, project };
}

function reporter(host) {
  const event = structuredClone(host.test.event);
  event.route = "/e/" + host.event.code;
  for (const invite of [event.member, event.visitor]) {
    invite.code = host.event.code;
    invite.info = host.event.info;
    invite.settings = host.event.settings;
  }
  const { title, location, starts_at, ends_at } = host.event.info;
  Object.assign(event.home.poster, { title, location, starts_at, ends_at });
  event.home.notifications = { items: [], unread_count: 0 };
  return fixtureFor(event, "plain");
}

export async function moderationCase(reverse = false) {
  const host = await managementCase("hackathon");
  const participant = reporter(host);
  const post = makePost(host, reverse);
  const { group, team, board, project } = activities(host, reverse);
  const targets = { post, team: group, project };
  const boards = { post: null, team: team.id, project: board.id };
  const rows = Object.keys(targets).map((kind, i) =>
    ContentReport.parse({
      id: id(510 + i),
      event_id: host.event.id,
      target_kind: kind,
      target_id: targets[kind].id,
      activity_id: boards[kind],
      reason: reasons[kind],
      created_at: earlier(host.test.event.home.as_of, 10 + 4 * i),
      status: "pending",
      version: 1,
      resolved_at: null,
    }),
  );
  return {
    host,
    participant,
    targets,
    team,
    board,
    rows,
    own: new Set(rows.map((row) => row.id)),
    reverse,
    revoked: false,
    outage: null,
    saved: [],
    writes: [],
    reads: [],
    notices: [],
  };
}

function reportRoot(state, activity) {
  return state.host.base + (activity ? "/activities" : "") + "/content-reports";
}

export function pathFor(state, row) {
  return reportRoot(state, !!row.activity_id) + "/" + row.id;
}

function listReports(state, role, path, query) {
  const { scope } = ContentReportQuery.parse(Object.fromEntries(query));
  if (role === "member" && scope === "manage") return denied();
  const items = state.rows.filter(
    (row) =>
      reportRoot(state, !!row.activity_id) === path &&
      (scope === "manage" || (role === "member" && state.own.has(row.id))),
  );
  return { json: ContentReportPage.parse({ items, next_cursor: null }) };
}

const failure = (status, code, message) => ({ status, json: { error: { code, message } } });
const denied = () => failure(403, "forbidden", "管理权限已变更，请返回活动主页。");
const missing = () => failure(404, "not_found", "未找到这条记录。");
const interrupted = () => failure(503, "unavailable", "暂时无法确认处理结果。");

function newsPage(state) {
  const items = state.notices.map((notice) => notice.item);
  const unread_count = items.filter((item) => !item.read_at).length;
  state.participant.event.home.notifications = NotificationSummary.parse({
    items: items.slice(0, 2),
    unread_count,
  });
  return NotificationPage.parse({ items, unread_count, next_cursor: null });
}

function deliver(state, row) {
  if (!state.own.has(row.id)) return;
  const item = NotificationItem.parse({
    id: id(520 + state.notices.length),
    kind: "report_result",
    title: "你的举报有处理结果",
    occurred_at: row.resolved_at,
    read_at: null,
  });
  const target = {
    kind: item.kind,
    event_id: row.event_id,
    target_id: row.id,
    version: row.version,
  };
  state.notices.unshift({ item, target });
  newsPage(state);
}

function handleNotice(state, method, path) {
  const base = state.host.base + "/notifications";
  if (path === base && method === "GET") return { json: newsPage(state) };
  for (const { item, target } of state.notices) {
    if (path === base + "/" + item.id + "/open" && method === "GET")
      return { json: NotificationOpen.parse({ status: "available", target }) };
    if (path === base + "/" + item.id + "/read" && method === "POST") {
      item.read_at = state.participant.event.home.as_of;
      newsPage(state);
      return { status: 204 };
    }
  }
  return missing();
}

function settle(state, row, action) {
  const status = action.decision === "hide" ? "hidden" : "kept";
  const resolved_at = earlier(state.participant.event.home.as_of, 3 - state.saved.length);
  Object.assign(
    row,
    ContentReport.parse({ ...row, status, version: row.version + 1, resolved_at }),
  );
  if (status === "hidden" && row.target_kind === "team") state.team.data.teams = [];
  if (status === "hidden" && row.target_kind === "project") state.board.data.entries = [];
  state.saved.push({ target: row.target_kind, status });
  deliver(state, row);
}

function decide(state, role, row, body) {
  if (role !== "host" || state.revoked) return denied();
  const action = ResolveContentReport.parse(body);
  if (row.status !== "pending" || action.version !== row.version)
    return failure(409, "conflict", "举报状态有变，请刷新后核查。");
  assert(!state.writes.some((item) => item.key === action.request_id), "意外重发处理请求");
  state.writes.push({ target: row.target_kind, key: action.request_id, decision: action.decision });
  const outage = state.outage;
  state.outage = null;
  if (outage === "before") return interrupted();
  settle(state, row, action);
  return outage === "after" ? interrupted() : { json: ContentReport.parse(row) };
}

function reportRequest(state, role, method, url, body) {
  const path = url.pathname;
  if (role === "host" && state.revoked) return denied();
  if (method === "GET" && path.endsWith("/content-reports")) {
    state.reads.push({ role, scope: url.searchParams.get("scope") });
    return listReports(state, role, path, url.searchParams);
  }
  const row = state.rows.find(
    (item) => path === pathFor(state, item) + (method === "POST" ? "/decision" : ""),
  );
  if (!row || (role === "member" && !state.own.has(row.id))) return missing();
  if (method === "POST") return decide(state, role, row, body);
  assert.equal(method, "GET");
  state.reads.push({
    role,
    kind: row.target_kind,
    status: row.status,
    attempts: state.writes.length,
  });
  return { json: ContentReport.parse(row) };
}

function posts(state, role, path) {
  const post = state.targets.post;
  const visible = state.rows.find((row) => row.target_kind === "post").status !== "hidden";
  const item = role === "host" ? post : { ...post, can_delete: false, can_pin: false };
  if (path === state.host.base + "/posts")
    return { json: PostPage.parse({ items: visible ? [item] : [], next_cursor: null }) };
  if (path === state.host.base + "/posts/" + post.id && visible) return { json: item };
  return missing();
}

export function reply(state, role, method, relative, body) {
  const url = new URL(relative, "https://moderation.invalid");
  const path = url.pathname;
  const { base } = state.host;
  if (!path.startsWith(base + "/")) return null;
  if (path.startsWith(base + "/posts") && method === "GET") return posts(state, role, path);
  if (path.startsWith(base + "/notifications") && role === "member")
    return handleNotice(state, method, path);
  const report = [true, false].some((activity) => {
    const root = reportRoot(state, activity);
    return path === root || path.startsWith(root + "/");
  });
  return report ? reportRequest(state, role, method, url, body) : null;
}
