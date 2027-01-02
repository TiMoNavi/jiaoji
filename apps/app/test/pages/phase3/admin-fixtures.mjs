// 只为本机页面提供虚构输入，沿用录屏中的活动、角色和七个板块。
import assert from "node:assert/strict";
import {
  BoardConfig,
  CheckinConfig,
  ContestConfig,
  CreateActivity,
  LotteryConfig,
  ScheduleConfig,
  TasksConfig,
  TeamConfig,
  UpdateActivity,
} from "@jiaoji/schema";
import { accounts, eventPath, key, schedule, stage } from "./scenes/stage.mjs";
import { venue } from "./scenes/venue.mjs";
import { people, perform, sampleCode, scanToken } from "./admin-actions.mjs";

export const root = eventPath + "/activities";
const schemas = {
  schedule: ScheduleConfig,
  checkin: CheckinConfig,
  team: TeamConfig,
  board: BoardConfig,
  contest: ContestConfig,
  tasks: TasksConfig,
  lottery: LotteryConfig,
};
export const sampleKinds = Object.keys(schemas);

function initial(state) {
  const { team, projects, group, checkin, tasks, lottery, list } = state.boards;
  assert.deepEqual(
    list.items.map((item) => item.kind),
    sampleKinds,
  );
  team.data.teams = [group];
  projects.data.by_team = false;
  projects.links = {};
  const cohort = people.slice(0, 3);
  const at = state.event.home.as_of;
  checkin.data.expected = people.length;
  checkin.data.present = cohort.map(({ user_id }) => ({ user_id, at, by: "scan", source: "scan" }));
  tasks.data.progress = cohort.map(({ user_id, display_name }) => ({
    user_id,
    name: display_name,
    done: [tasks.config.tasks[0].id],
  }));
  tasks.data.codes = { [tasks.config.tasks[1].id]: sampleCode };
  lottery.links = {};
  lottery.data.remaining = people.length;
}

export async function adminCase() {
  const state = await stage([2]);
  state.rival = true;
  state.boards = venue(state);
  initial(state);
  state.staff = true;
  state.rejections = [];
  state.requests = new Set();
  state.changes = [];
  state.activities = (role) => list(state, role).items;
  state.respond = (call) => respond(state, call);
  return state;
}

function list(state, role) {
  const host = role === "host";
  const onsite = host || (role === "leader" && state.staff);
  const all = state.boards.list.items;
  const items = host
    ? all
    : all.filter((item) => item.open && ["schedule", "checkin", "tasks"].includes(item.kind));
  return {
    role: host ? "organizer" : "member",
    participant: !host,
    onsite,
    items: onsite
      ? items
      : items.map((item) => {
          if (item.kind === "tasks") return { ...item, data: { done: {} } };
          if (item.kind === "checkin") return { ...item, data: { checked_in_at: null } };
          return item;
        }),
  };
}

function addGate(state, body) {
  const { agenda, list } = state.boards;
  assert(!state.gate);
  const session = agenda.config.items.find((item) => item.track === "体验厅");
  const input = CreateActivity.parse(body);
  assert.deepEqual(input, {
    kind: "checkin",
    open: false,
    title: "体验厅 · 触感地图试玩签到",
    config: { item_id: session.id },
    links: { sessions: agenda.id },
  });
  state.gate = {
    ...input,
    config: CheckinConfig.parse(input.config),
    id: key(63),
    version: 0,
    data: { checked_in_at: null, present: [], expected: people.length },
  };
  list.items.push(state.gate);
  return state.gate;
}

function patch(state, item, body) {
  const { version, ...changes } = UpdateActivity.parse(body);
  assert.equal(version, item.version);
  assert(Object.keys(changes).length);
  if (changes.config) changes.config = schemas[item.kind].parse(changes.config);
  if (changes.links && item.kind === "board") {
    assert.deepEqual(changes.links, { teams: state.boards.team.id });
    assert.equal(item.data.entries.length, 0);
    item.data.by_team = true;
  }
  if (changes.links && item.kind === "lottery") {
    assert.deepEqual(changes.links, {
      attendees: state.boards.checkin.id,
      completions: state.boards.tasks.id,
    });
    assert.equal(changes.config.min_tasks, 1);
    item.data.remaining = 3;
  }
  Object.assign(item, changes, { version: version + 1 });
  return item;
}

function reject(state, { role, path }, status, code, message) {
  state.rejections.push({ role, path, status });
  return { status, json: { error: { code, message } } };
}

function readAtDesk(state, item, call, subpath) {
  const { role } = call;
  assert(role === "host" || (role === "leader" && state.staff), "普通成员不得取码或加载工作名单");
  assert(item.kind === "tasks" || item.id === state.gate.id);
  if (subpath === "code") {
    assert.equal(item.id, state.gate.id);
    assert(item.open && Date.parse(item.config.opens_at) <= Date.parse(state.event.home.as_of));
    state.issued = true;
    return { json: { token: scanToken, refresh_in: 60 } };
  }
  assert.equal(subpath, "people");
  if (state.denyPeople)
    return reject(state, call, 403, "forbidden", "暂时无法核对现场权限，请联系主办方。");
  const self_id = accounts[role].id;
  const items = people.filter((person) => item.kind !== "tasks" || person.user_id !== self_id);
  return { json: { self_id, items } };
}

function write(state, item, call, subpath) {
  const { method, body, role } = call;
  const note = (board, change) => {
    state.changes.push({ role, kind: board.kind, change });
    return { json: board };
  };
  if (subpath === "actions") {
    assert.equal(method, "POST");
    if (state.expired && role === "member") {
      assert.equal(body.action, "scan");
      assert.deepEqual(body.input, { token: scanToken });
      return reject(state, call, 422, "validation_failed", "请重新扫码");
    }
    return note(perform(state, item, call), body.action);
  }
  assert.equal(role, "host");
  assert(!subpath);
  if (!item) {
    assert.equal(method, "POST");
    return note(addGate(state, body), "create");
  }
  assert.equal(method, "PATCH");
  return note(patch(state, item, body), "update");
}

function respond(state, call) {
  const { path, role, method } = call;
  if (path === eventPath + "/phases" && method === "GET") return { json: schedule(state) };
  if (path === eventPath + "/updates") {
    assert.equal(role, "host");
    assert.equal(method, "GET");
    // 立即结束模拟流，让后台走断线重连和定时补读。实时推送由联调单独验证。
    return { contentType: "text/event-stream", body: "" };
  }
  if (!path.startsWith(root + "/") && path !== root) return;
  if (path === root + "/content-reports") return;
  if (path === root) {
    if (method === "GET") return { json: list(state, role) };
    return write(state, null, call);
  }
  const [id, subpath, extra] = path.slice(root.length + 1).split("/");
  const item = state.boards.list.items.find((entry) => entry.id === id);
  assert(item && !extra, "未知的现场接口 " + path);
  if (method === "GET") return readAtDesk(state, item, call, subpath);
  return write(state, item, call, subpath);
}
