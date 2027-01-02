// node --import tsx --test --test-concurrency=1 apps/app/test/pages/phase3/admin-offline.mjs
// 不打开浏览器、不监听端口。检查虚构读写和各角色拿到的数据，实际点击另跑 admin-boards.mjs。
import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTIVITY_BLOCKS, ACTIVITY_KINDS, blockDefinition } from "@jiaoji/schema";
import { reviewAdminBoards } from "./admin-boards.mjs";
import { adminCase, root, sampleKinds } from "./admin-fixtures.mjs";
import { scanToken, scoreSample, submitSample } from "./admin-actions.mjs";
import { hallsCase } from "./halls-pages.mjs";
import { accounts, getPageData, eventPath, key } from "./scenes/stage.mjs";

function client(state) {
  let index = 100;
  const request = (role, method, suffix, body) =>
    state.respond({ role, method, path: root + suffix, body });
  const read = (role, suffix = "") => request(role, "GET", suffix);
  const patch = (item, changes) =>
    request("host", "PATCH", "/" + item.id, { version: item.version, ...changes }).json;
  const act = (role, item, action, input) =>
    request(role, "POST", "/" + item.id + "/actions", {
      action,
      input,
      request_id: key(++index),
    });
  return { read, patch, act, request };
}

function session(state, { patch, request, read }) {
  const { agenda } = state.boards;
  const item = { ...agenda.config.items[1], id: key(60), track: "体验厅", title: "触感地图试玩" };
  patch(agenda, { config: { items: [...agenda.config.items, item] } });
  const { json: gate } = request("host", "POST", "", {
    kind: "checkin",
    open: false,
    title: "体验厅 · 触感地图试玩签到",
    config: { item_id: item.id },
    links: { sessions: agenda.id },
  });
  patch(gate, { config: { ...gate.config, opens_at: "2031-09-16T05:00:00.000Z" } });
  assert.equal(gate.open, false);
  assert(!read("member").json.items.some((item) => item.id === gate.id));
  assert.throws(() => read("host", "/" + gate.id + "/code"));
  patch(gate, { open: true });
  assert(read("member").json.items.some((item) => item.id === gate.id));
  return gate;
}

test("七种旧样例仍能添加，新说明分别提供记录、外部窗口和仅主办方可用的总结", () => {
  assert.deepEqual(sampleKinds, [
    "schedule",
    "checkin",
    "team",
    "board",
    "contest",
    "tasks",
    "lottery",
  ]);
  assert.deepEqual(
    ACTIVITY_BLOCKS.map(({ kind }) => kind),
    ACTIVITY_KINDS,
  );
  for (const kind of sampleKinds) assert(ACTIVITY_KINDS.includes(kind));
  for (const kind of ["article", "survey", "poll", "relay", "echo_wall", "field_notes"]) {
    assert(ACTIVITY_KINDS.includes(kind));
    assert(!sampleKinds.includes(kind));
    assert(blockDefinition(kind).pages.includes("settings"));
  }
  for (const kind of ["article", "survey", "poll", "relay"])
    assert.equal(blockDefinition(kind).engine, "records");
  const external = blockDefinition("echo_wall");
  assert.equal(external.engine, "external");
  assert(external.external.permissions.includes("self.nickname"));
  const summary = blockDefinition("field_notes");
  assert.equal(summary.engine, "automation");
  assert(!summary.pages.includes("member"));
  assert.equal(summary.automation.actor, "organizer");
  assert.equal(summary.automation.audience, "organizer");
  assert.equal(summary.automation.publish, "confirm");
  assert.deepEqual(summary.automation.sources, ["organizer.notes"]);
  assert(summary.automation.maximumFen > 0);
});

test("旧活动各次快照的入口编号始终与对应板块一致，断线模拟只接受主办方订阅", async () => {
  const state = await adminCase();
  for (const { home } of Object.values(state.events)) {
    for (const { kind, activity, instance_id } of home.slots.filter((slot) => slot.activity)) {
      assert.equal(instance_id, activity.activity_id);
      assert.equal(instance_id, state.ids[kind]);
    }
  }
  const subscribe = (role, method) => state.respond({ role, method, path: eventPath + "/updates" });
  assert.deepEqual(subscribe("host", "GET"), { contentType: "text/event-stream", body: "" });
  assert.throws(() => subscribe("member", "GET"));
  assert.throws(() => subscribe("host", "POST"));
});

test("七类现场板块与总览共享同一份状态，旧版本、未到时间和越权请求不能假成功", async () => {
  assert.equal(typeof reviewAdminBoards, "function");
  const state = await adminCase();
  const { team } = state.boards;
  const clients = client(state);
  const { read, patch, request } = clients;
  assert.deepEqual(
    read("host").json.items.map((item) => item.kind),
    sampleKinds,
  );
  const setup = () => getPageData(state, "host", eventPath + "/setup").activities;
  const before = team.version;
  patch(team, { open: false });
  assert(!setup().find((item) => item.id === team.id).open);
  assert.throws(() => patch(team, { version: before, open: true }));
  assert.throws(() =>
    request("member", "PATCH", "/" + team.id, { version: team.version, open: true }),
  );
  const gate = session(state, clients);
  assert.equal(setup().filter((item) => item.kind === "checkin").length, 2);
  patch(gate, { config: { ...gate.config, opens_at: "2031-09-16T06:00:00.000Z" } });
  assert.throws(() => read("host", "/" + gate.id + "/code"));
});

test("分厅直达链接各有自己的首页入口，同名者在另一厅的签到不算本人的记录", async () => {
  const state = await hallsCase();
  const [east, west] = state.gates;
  const { read, act } = client(state);
  const entrances = () => {
    const call = { role: "member", method: "GET", path: eventPath + "/home" };
    return state.respond(call).json.slots.filter((slot) => slot.kind === "checkin");
  };
  assert.deepEqual(
    entrances().map((slot) => slot.instance_id),
    [east.id, west.id],
  );
  assert.deepEqual(
    entrances().map((slot) => slot.status),
    ["available", "available"],
  );
  const { token } = read("leader", "/" + east.id + "/code").json;
  const { data } = act("member", east, "scan", { token }).json;
  assert.equal(data.session_label, east.data.session_label);
  assert.equal(data.present, undefined);
  assert.deepEqual(
    entrances().map((slot) => slot.status),
    ["completed", "available"],
  );
});

test("分场签到和整场各自记账，扫码回执、普通成员和撤权后的响应不含现场名单", async () => {
  const state = await adminCase();
  const clients = client(state);
  const { read, act } = clients;
  const gate = session(state, clients);
  const path = "/" + gate.id;
  assert.equal(read("host", path + "/code").json.token, scanToken);
  const scan = () => act("member", gate, "scan", { token: scanToken });
  assert.equal(scan().json.data.source, "scan");
  assert.equal(scan().json.data.present, undefined);
  assert.equal(gate.data.present.length, 1);
  state.expired = true;
  assert.equal(scan().status, 422);
  const person = { user_id: accounts.judge.id };
  act("leader", gate, "mark", { ...person, present: true });
  assert.equal(gate.data.present[1].source, "staff");
  act("leader", gate, "mark", { ...person, present: false });
  assert.equal(gate.data.present.length, 1);
  assert.equal(state.boards.checkin.data.present.length, 3);
  const tasks = state.boards.tasks;
  const list = read("leader", "/" + tasks.id + "/people").json;
  assert(!list.items.some((person) => person.user_id === list.self_id));
  const task = { ...person, task_id: tasks.config.tasks.at(-1).id };
  act("leader", tasks, "mark", { ...task, done: true });
  act("leader", tasks, "mark", { ...task, done: false });
  state.denyPeople = true;
  assert.equal(read("leader", path + "/people").status, 403);
  state.staff = false;
  for (const role of ["member", "leader"]) {
    assert(!read(role).json.onsite);
    assert.throws(() => read(role, path + "/code"));
    assert.throws(() => read(role, path + "/people"));
    assert(!read(role).json.items.some(({ data }) => data.present || data.codes || data.progress));
  }
});

test("赛道和公布撤回使用同一份虚构项目，作废后的补抽不重复", async () => {
  const state = await adminCase();
  const { team, projects, contest, lottery, tasks, checkin } = state.boards;
  const { patch, act } = client(state);
  patch(projects, { links: { teams: team.id } });
  submitSample(state);
  patch(contest, { config: { ...contest.config, tracks: ["无障碍"] } });
  act("host", contest, "assign", { entry_id: projects.data.entries[0].id, track: "无障碍" });
  scoreSample(state);
  act("host", contest, "publish", {});
  assert(contest.data.published_at);
  act("host", contest, "unpublish", {});
  assert.equal(contest.data.published_at, null);
  patch(lottery, {
    config: { ...lottery.config, min_tasks: 1 },
    links: { attendees: checkin.id, completions: tasks.id },
  });
  const draw = () => act("host", lottery, "draw", { prize_id: lottery.config.prizes[0].id });
  draw();
  assert.deepEqual(
    lottery.data.winners.map((row) => row.name),
    ["顾言", "知遥"],
  );
  act("host", lottery, "void", { user_id: accounts.leader.id });
  draw();
  assert.deepEqual(
    lottery.data.winners.map((row) => row.name),
    ["知遥", "向晴"],
  );
});
