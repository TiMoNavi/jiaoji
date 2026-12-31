import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  ActivityPresetStatus,
  BoardConfig,
  CheckinConfig,
  ContestConfig,
  CreateActivity,
  ScheduleConfig,
  TasksConfig,
  TeamConfig,
  UpdateActivity,
} from "@jiaoji/schema";

export const sessionName = "组队交流与选题";
export const taskName = "在工具台试用一块传感器";

function activity(kind, title, config, data, links = {}) {
  return { id: randomUUID(), kind, title, config, links, data, open: true, version: 0 };
}

function contestFor(board) {
  const config = ContestConfig.parse({
    tracks: [],
    criteria: [{ id: randomUUID(), name: "完成度", max: 100 }],
    judges: [],
    audience_votes: 1,
    closes_at: null,
  });
  const data = {
    entries: [],
    is_judge: false,
    my_scores: {},
    my_votes: [],
    published_at: null,
    results: [],
  };
  return activity("contest", "比赛", config, data, { entries: board.id });
}

export function hackathon() {
  const schedule = activity("schedule", "日程", ScheduleConfig.parse({ items: [] }), {
    favorites: [],
    conflicts: [],
  });
  const checkin = activity("checkin", "签到", CheckinConfig.parse({ item_id: null }), {
    checked_in_at: null,
    present: [],
    expected: 0,
  });
  const team = activity("team", "组队", TeamConfig.parse({ max_size: 5, closes_at: null }), {
    teams: [],
    my_team_id: null,
    applied: [],
  });
  const board = activity(
    "board",
    "项目看板",
    BoardConfig.parse({ closes_at: null }),
    {
      entries: [],
      by_team: true,
    },
    { teams: team.id },
  );
  return [schedule, checkin, team, board, contestFor(board)];
}

function issue(item) {
  if (!item.open) return [];
  const fields = {
    schedule: ["items", "请添加至少一个日程环节"],
    contest: ["judges", "请从本场成员中指定评委"],
    tasks: ["tasks", "请添加至少一个打卡任务"],
  };
  const problem = fields[item.kind];
  if (!problem) return [];
  const [field, action] = problem;
  if (item.config[field].length) return [];
  return [
    {
      activity_id: item.id,
      kind: item.kind,
      field,
      message: action + "，或先关闭" + item.title + "。",
    },
  ];
}

export function readSetup(items) {
  const status = ActivityPresetStatus.parse({
    created: true,
    activities: items,
    issues: items.flatMap(issue),
  });
  return {
    ...status,
    template_id: "hackathon",
    state: "ready",
    defaults: { roster: "admit", needs_visibility: "members" },
  };
}

export function addTasks(items, body) {
  const input = CreateActivity.parse(body);
  assert.deepEqual(input, { kind: "tasks", title: "打卡任务", open: false });
  assert.equal(
    items.some((item) => item.kind === "tasks"),
    false,
  );
  const config = TasksConfig.parse({ tasks: [], closes_at: null });
  const next = activity(input.kind, input.title, config, { done: {}, progress: [] });
  next.open = input.open;
  items.push(next);
  return next;
}

export function patchBoard(items, id, body) {
  const item = items.find((entry) => entry.id === id);
  assert(item && (item.open || item.kind === "tasks"));
  const change = UpdateActivity.parse(body);
  assert.equal(change.version, item.version);
  if (item.kind === "contest") {
    assert.deepEqual(change, { version: item.version, open: false });
    assert.equal(item.config.judges.length, 0);
    item.open = false;
  } else if (change.open === true) {
    assert.equal(item.kind, "tasks");
    assert(!item.open && item.config.tasks.length === 1);
    assert.deepEqual(change, { version: item.version, open: true });
    item.open = true;
  } else {
    assert.equal(item.open, item.kind === "schedule");
    const schema = { schedule: ScheduleConfig, tasks: TasksConfig }[item.kind];
    assert(schema);
    item.config = schema.parse(change.config);
  }
  item.version++;
  return item;
}

export function verifySetup(items, event) {
  assert.deepEqual(readSetup(items).issues, []);
  assert.deepEqual(
    items.map((item) => item.kind),
    ["schedule", "checkin", "team", "board", "contest", "tasks"],
  );
  const [schedule, checkin, team, board, contest, tasks] = items;
  assert.deepEqual(
    items.map((item) => item.open),
    [true, true, true, true, false, true],
  );
  assert.deepEqual(
    items.map((item) => item.version),
    [1, 0, 0, 0, 1, 2],
  );
  assert.equal(checkin.config.item_id, null);
  assert.equal(board.links.teams, team.id);
  assert.equal(contest.links.entries, board.id);
  const [session] = schedule.config.items;
  assert.equal(session.title, sessionName);
  assert.equal(session.track, "主会场");
  assert.equal(Date.parse(session.starts_at), Date.parse(event.info.starts_at));
  assert.equal(Date.parse(session.ends_at), Date.parse("2031-09-16T04:00:00Z"));
  assert.equal(tasks.config.tasks[0].title, taskName);
  assert.equal(tasks.config.tasks[0].verify, "self");
}
