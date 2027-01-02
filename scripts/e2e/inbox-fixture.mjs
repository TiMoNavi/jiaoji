// 按预先写好的公开 HTTP 路径和业务结果回放，不调用服务、不模拟真实登录。
import { randomUUID } from "node:crypto";

const titles = {
  approval: "你的报名状态有更新",
  announcement: "活动有新公告",
  schedule: "活动日程有调整",
  phase: "活动已切换时段",
  team_request: "你收到了一条入队申请",
  team_result: "你的入队申请有更新",
  introduction: "你收到了一条好友申请",
  introduction_result: "你的好友申请有更新",
  report_result: "你的举报有处理结果",
};

const reply = (status, data) => ({
  status,
  data,
  headers: new Headers({ "cache-control": "no-store" }),
});
const path = (id) => "/api/events/" + id;
const code = "PAPER";
const host = randomUUID(),
  member = randomUUID(),
  peer = randomUUID();
const full = [host, member, peer];
const active = [host, member];
const expired = { status: "expired", message: "这条通知的内容已失效，请回活动查看最新信息。" };
const forbidden = { status: "forbidden", message: "你目前无权查看这项内容，请联系主办方。" };

// 回放中的三次介绍同场、同收件人且在同一时间窗。旧链接只覆盖当时已投递的请求。
function prior(rows, target) {
  return rows.filter(
    (row) => row.target.kind === "introduction" && row.target.version <= target.version,
  );
}

function introTarget(rows, target) {
  const history = prior(rows, target);
  if (history.every((row) => row.hidden)) return null;
  if (history.length === 1) return target;
  return { ...target, target_id: target.event_id, version: 1 };
}

function visible(rows) {
  const pending = rows.filter((row) => row.item.kind === "introduction" && !row.hidden);
  const latest = pending[0];
  return rows.flatMap((row) => {
    if (row.target.kind !== "introduction") return [row];
    if (row !== latest) return [];
    if (pending.length === 1) return [row];
    const item = { ...row.item, title: "有 2 人想认识你" };
    if (pending.some((entry) => entry.item.read_at === null)) item.read_at = null;
    return [{ ...row, item }];
  });
}

function maskPeer(rows) {
  for (const { owner, item } of rows) {
    if (owner === peer && item.kind !== "approval") {
      item.title = "活动权限已变更，请联系主办方。";
      item.kind = null;
    }
  }
}

function messages(event, opens) {
  const rows = [];
  const gone = new Set();
  function deliver(kind, recipients, source, revision) {
    const time = Date.parse("2030-08-14T10:00:00Z") + rows.length;
    for (const owner of recipients) {
      const item = {
        kind,
        id: randomUUID(),
        title: titles[kind],
        read_at: null,
        occurred_at: new Date(time).toISOString(),
      };
      const target = { kind, event_id: event, target_id: source, version: revision ?? time };
      rows.unshift({ owner, item, target });
    }
  }
  function open({ item, target }) {
    if (item.kind === null) return reply(200, forbidden);
    if (
      target.kind === "phase" &&
      rows.some((row) => row.target.kind === "phase" && row.target.version > target.version)
    )
      return reply(200, expired);
    if (target.kind === "introduction") {
      target = introTarget(rows, target);
      if (!target) return reply(200, expired);
    } else if (gone.has(target.target_id + "/" + target.kind)) return reply(200, expired);
    opens.set(item.kind, (opens.get(item.kind) ?? 0) + 1);
    return reply(200, { status: "available", target });
  }
  function expire(id, kind) {
    if (kind === "introduction") rows.find((row) => row.target.target_id === id).hidden = true;
    else gone.add(id + "/" + kind);
  }
  return { rows, deliver, open, remove: () => maskPeer(rows), expire };
}

function list(rows, query) {
  const cursor = query.get("cursor");
  const start = cursor ? rows.findIndex((row) => row.item.id === cursor) + 1 : 0;
  if (cursor && !start) return reply(404);
  const groupCursor = rows[start - 1]?.target.kind === "introduction";
  const older = new Set(rows.slice(start).map((row) => row.item.id));
  const all = visible(rows);
  const page = all.filter(
    ({ item }) => older.has(item.id) && !(groupCursor && item.kind === "introduction"),
  );
  const limit = Number(query.get("limit") ?? 20);
  return reply(200, {
    items: page.slice(0, limit).map((row) => ({ ...row.item })),
    unread_count: all.filter((row) => !row.item.read_at).length,
    next_cursor: limit < page.length ? page[limit - 1].item.id : null,
  });
}

function mailbox({ rows, open }, owner, url, method) {
  const own = rows.filter((row) => row.owner === owner);
  const [, , , , , id, action] = url.pathname.split("/");
  if (!id && method === "GET") return list(own, url.searchParams);
  const now = new Date().toISOString();
  const mark = (row) => {
    row.item.read_at ??= now;
  };
  if (id === "read-all" && method === "POST") {
    own.forEach(mark);
    return reply(204);
  }
  const row = own.find((item) => item.item.id === id);
  if (!row) return reply(404);
  if (action === "open" && method === "GET") return open(row);
  if (action === "read" && method === "POST") {
    if (row.target.kind === "introduction") prior(own, row.target).forEach(mark);
    else mark(row);
    return reply(204);
  }
  return reply(405);
}

function booking({ add, deliver, expire, root, id }) {
  const join = "/api/invites/" + code + "/join";
  const decide = (user, action, version) => {
    const endpoint = root + "/members/" + user;
    add(host, "PATCH", endpoint, 204, null, () => deliver("approval", [user], id, version), action);
    add(host, "PATCH", endpoint, action === "reject" ? 404 : 204, null, null, action);
  };
  add(host, "POST", "/api/events", 201, { id, status: "draft" });
  add(host, "POST", root + "/publish", 200, { code, join_policy: "approval" });
  add(peer, "GET", root + "/notifications", 403);
  add(member, "POST", join, 200, { state: "pending" });
  add(peer, "POST", join, 200, { state: "pending" });
  decide(member, "reject", 1);
  add(member, "POST", join, 200, { state: "pending" });
  decide(member, "approve", 2);
  const announcement = "折页工坊请自备一张纸";
  const invite = "/api/invites/" + code;
  const saved = {
    announcement_public: false,
    announcement_revision: 1,
    announcement_recipient_count: 1,
  };
  add(host, "PATCH", root, 200, saved, () => deliver("announcement", [member], id, 1));
  add(host, "PATCH", root, 200, saved);
  add(member, "GET", root + "/home", 200, { announcement });
  add(peer, "GET", invite, 200, { announcement: "" });
  add(host, "PATCH", root, 200, { announcement_revision: 2 });
  add(peer, "GET", invite, 200, { announcement });
  add(host, "PATCH", root, 200, {}, () => expire(id, "announcement"));
  add(peer, "GET", invite, 200, { announcement: "" });
  add(member, "GET", root + "/home", 200, { announcement: "" });
  decide(peer, "approve", 1);
  const post = randomUUID();
  add(host, "POST", root + "/posts", 201, { id: post }, () =>
    deliver("announcement", full, post, 1),
  );
  add(host, "PATCH", root + "/posts/" + post, 200, {});
  add(host, "DELETE", root + "/posts/" + post, 204, null, () => expire(post, "announcement"));
}

function shift({ id, root, add, deliver }, revision, audience) {
  const url = root + "/phases";
  add(member, "GET", url, 200, { revision });
  add(host, "POST", url + "/switch", 200, { revision: revision + 1 }, () =>
    deliver("phase", audience, id, revision + 1),
  );
  add(host, "POST", url + "/switch", 409);
}

function activities({ add, deliver, root, expire }) {
  const create = root + "/activities";
  const board = randomUUID(),
    schedule = create + "/" + board;
  add(host, "POST", create, 201, { id: board, version: 1 });
  add(member, "POST", schedule + "/actions", 200, {}, null, "favorite");
  add(host, "PATCH", schedule, 200, { version: 2 }, () => deliver("schedule", [member], board, 2));
  add(host, "PATCH", schedule, 409);
  add(member, "POST", schedule + "/actions", 200, {}, () => expire(board, "schedule"), "favorite");
  const team = randomUUID(),
    actions = create + "/" + team + "/actions";
  const teamId = randomUUID(),
    application = randomUUID();
  const data = { teams: [{ id: teamId, my_application: { id: application } }] };
  add(host, "POST", create, 201, { id: team });
  add(member, "POST", actions, 200, { data: { my_team_id: teamId } }, null, "create");
  add(
    peer,
    "POST",
    actions,
    200,
    { data },
    () => deliver("team_request", [member], application, 1),
    "apply",
  );
  add(peer, "POST", actions, 200, { data }, null, "apply");
  add(
    member,
    "POST",
    actions,
    200,
    {},
    () => {
      expire(application, "team_request");
      deliver("team_result", [peer], application, 2);
    },
    "accept",
  );
  add(member, "POST", actions, 200, {}, null, "accept");
}

const requests = "/api/contacts/requests";

function introduction({ id, add, deliver }, sender, keys = new Set()) {
  const grant = randomUUID();
  const pending = { id: grant, status: "pending" };
  let key;
  add(sender, "POST", requests, 201, { ...pending, already_sent: false }, (input) => {
    if (input.event_id !== id || input.target_id !== peer || !input.request_id)
      throw Error("介绍上下文缺失");
    const expected =
      sender === host ? "想邀请你来纸船展台交流布展经验" : "想请教纸船折法，现场请找折页队";
    if (input.message !== expected) throw Error("申请理由或发件人不符");
    key = input.request_id;
    if (keys.has(key)) throw Error("创建新介绍复用了旧请求号");
    keys.add(key);
    deliver("introduction", [peer], grant);
  });
  add(sender, "POST", requests, 200, { ...pending, already_sent: true }, (input) => {
    if (input.request_id !== key) throw Error("重试未复用请求号");
  });
  return grant;
}

function skipped(room, grant, keys) {
  const { add, id } = room;
  const path = "/api/contacts/inbox?peer_id=" + peer;
  const pending = { id: grant, status: "pending" };
  const message = "想请教纸船折法，现场请找折页队";
  const outgoing = [{ ...pending, message, targetId: peer, event_id: id }];
  const box = { incoming: [], outgoing, contacts: [] };
  function unchanged() {
    add(member, "GET", path, 200, box);
    add(peer, "GET", requests + "?event_id=" + id, 200, { incoming: [], outgoing: [] });
  }
  add(member, "GET", path, 200, box);
  decide(room, grant, "ignored");
  unchanged();
  for (const replay of [true, false]) {
    add(member, "POST", requests, 200, { ...pending, already_sent: true }, (input) => {
      if (input.event_id !== id || input.target_id !== peer || !input.request_id)
        throw Error("重试没有指向同一个人和同一场活动");
      if (keys.has(input.request_id) !== replay || (input.message === message) !== replay)
        throw Error("应先原样重试，再换请求号和留言");
      keys.add(input.request_id);
    });
    unchanged();
  }
  const revoked = { id: grant, status: "revoked" };
  add(member, "PATCH", requests + "/" + grant, 200, revoked, null, "withdraw");
  add(member, "GET", path, 200, { ...box, outgoing: [] });
}

function decide({ add, deliver, expire }, grant, choice) {
  const url = requests + "/" + grant;
  add(peer, "PATCH", url, 200, {}, (input) => {
    if (input.decision !== choice) throw Error("介绍回应不符");
    expire(grant, "introduction");
    if (choice === "accepted") deliver("introduction_result", [member], grant);
  });
  add(peer, "PATCH", url, 409);
}

function introductions(room) {
  const keys = new Set();
  const first = introduction(room, member, keys);
  const second = introduction(room, host);
  const revoked = { id: second, status: "revoked" };
  room.add(
    host,
    "PATCH",
    requests + "/" + second,
    200,
    revoked,
    () => room.expire(second, "introduction"),
    "withdraw",
  );
  skipped(room, first, keys);
  const third = introduction(room, member, keys);
  const pending = { id: third, status: "pending" };
  room.add(peer, "PATCH", requests + "/" + third, 200, pending, null, "defer");
  decide(room, third, "accepted");
  return third;
}

function moderation({ root, add, deliver }, project) {
  const id = randomUUID(),
    target = randomUUID();
  const base = root + (project ? "/activities" : "/posts");
  const url = root + (project ? "/activities" : "") + "/content-reports";
  const decision = url + "/" + id + "/decision";
  add(project ? host : member, "POST", base, 201, { id: target });
  if (project) {
    const data = { entries: [{ id: randomUUID() }] };
    add(member, "POST", base + "/" + target + "/actions", 200, { data }, null, "submit");
  }
  add(peer, "POST", url, 201, { id, status: "pending" });
  add(peer, "POST", url, 201, { id, status: "pending" });
  add(host, "POST", decision, 200, {}, () => deliver("report_result", [peer], id, 2));
  add(host, "POST", decision, 200, {});
  add(peer, "GET", url + "/" + id, 200, { status: "hidden", version: 2 });
  add(member, "GET", url + "/" + id, 404);
  if (!project) add(member, "GET", base + "/" + target, 404);
}

function finish(room, other, grant) {
  const { add, remove, expire, deliver, id, root } = room;
  add(host, "POST", "/api/events", 201, { id: other.id, status: "draft" });
  add(host, "POST", other.root + "/publish", 200, { code, join_policy: "open" });
  add(member, "POST", "/api/invites/" + code + "/join", 200, { state: "active" });
  add(host, "PATCH", other.root, 200, {}, () =>
    other.deliver("announcement", [member], other.id, 1),
  );
  function removed() {
    remove();
    expire(grant, "introduction_result");
    deliver("approval", [peer], id, 2);
  }
  add(host, "PATCH", root + "/members/" + peer, 204, null, removed, "remove");
  add(host, "PATCH", root + "/members/" + peer, 204, null, null, "remove");
  shift(room, 2, active);
}

// 主路径按顺序回放，收件箱轮询与多人并发读取可任意交错。
export function rehearsal() {
  const opens = new Map(),
    queue = [];
  function add(user, method, url, status, data, effect, action) {
    queue.push({ user, method, url, status, data, effect, action });
  }
  function create(id) {
    return { id, root: path(id), add, ...messages(id, opens) };
  }
  const room = create(randomUUID()),
    other = create(randomUUID());
  booking(room);
  shift(room, 1, full);
  activities(room);
  const grant = introductions(room);
  moderation(room, false);
  moderation(room, true);
  finish(room, other, grant);
  function request(user, url, { method, body }) {
    const expected = queue[0];
    if (expected && expected.url === url && expected.user === user && expected.method === method) {
      if (expected.action && expected.action !== body?.action) return reply(422);
      queue.shift();
      expected.effect?.(body);
      return reply(expected.status, expected.data);
    }
    if (url === room.root + "/home" && method === "GET") {
      const own = room.rows.filter((row) => row.owner === user);
      const { items, unread_count } = list(own, new URLSearchParams({ limit: "2" })).data;
      return reply(200, { event_id: room.id, notifications: { items, unread_count } });
    }
    const venue = [room, other].find((entry) => url.startsWith(entry.root + "/notifications"));
    if (!venue) return reply(400);
    return mailbox(venue, user, new URL(url, "http://example.invalid"), method);
  }
  const actor = (id) => ({ id, request: (...args) => request(id, ...args) });
  return { host: actor(host), member: actor(member), peer: actor(peer), opens };
}
