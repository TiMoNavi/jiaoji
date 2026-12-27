import assert from "node:assert/strict";
import { ActivityAction } from "@jiaoji/schema";
import { accounts, advance, eventPath, key, stage } from "./stage.mjs";
import { venue } from "./venue.mjs";

const person = (role) => ({
  user_id: accounts[role].id,
  display_name: accounts[role].display_name,
});
const root = eventPath + "/activities/";
export const team = {
  name: "微光队",
  recruiting: "想给窗台的植物做一盏会提醒浇水的灯。",
  gaps: ["电路调试", "外壳设计"],
};
export const note = "我会接传感器，也能画外壳草图。";
export const project = {
  title: "会呼吸的窗台灯",
  summary: "土壤变干时，灯光慢慢明灭。浇过水后，灯光恢复常亮。",
  gaps: ["不同花土的测试反馈"],
  url: "",
};

// 对照作品由另一支虚构队伍提前提交。两件作品都在录制过程中由评委现打分。
function otherGroup() {
  const group = {
    id: key(61),
    name: "拾音队",
    leader_id: accounts.rival.id,
    members: [person("rival")],
    recruiting: "让听见的节奏变成灯光。",
    gaps: [],
    remaining: 1,
    recruitment_open: false,
  };
  const entry = {
    id: key(62),
    team_id: group.id,
    title: "节拍小方灯",
    by: group.name,
    members: group.members,
    summary: "跟着桌面上轻敲的节拍改变灯光。",
    gaps: [],
    url: "",
    mine: false,
    updated_at: "2031-09-16T05:00:00.000Z",
  };
  return { group, entry };
}

function roles(state, role) {
  const { group, team, projects, contest } = structuredClone(state.boards);
  const applicant = role === "member";
  const leading = role === "leader";
  const manager = role === "host";
  const joined = leading || (applicant && state.accepted);
  if (state.created) {
    team.data.my_team_id = joined ? group.id : null;
    if (!leading && !manager) delete group.applicants;
    if (applicant && state.applied) {
      group.my_application = { id: key(9), status: state.accepted ? "accepted" : "pending" };
      if (!state.accepted) team.data.applied = [group.id];
    }
    team.data.teams.unshift(group);
  }
  for (const entry of projects.data.entries) entry.mine = joined && entry.team_id === group.id;
  contest.data.entries = projects.data.entries.map(({ id, title, by, mine }) => ({
    id,
    title,
    by,
    mine,
    track: "",
  }));
  contest.data.is_judge = role === "judge";
  contest.data.my_scores = role === "judge" ? structuredClone(state.scores) : {};
  if (manager || contest.data.published_at) contest.data.results = rankings(state);
  const items = { team, board: projects, contest };
  return state.list(role).map((item) => items[item.kind] ?? item);
}

function rankings(state) {
  const result = state.boards.projects.data.entries.map(({ id, title, by }) => {
    const scores = state.scores[id];
    const score = scores ? Object.values(scores).reduce((sum, value) => sum + value, 0) : null;
    return {
      entry_id: id,
      title,
      by,
      track: "",
      score,
      judged_by: scores ? 1 : 0,
      votes: 0,
      rank: null,
    };
  });
  result.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  result.forEach((item, index) => {
    if (item.score !== null)
      item.rank =
        index > 0 && result[index - 1].score === item.score ? result[index - 1].rank : index + 1;
  });
  return result;
}

function formTeam(state, { action, input }) {
  const { group } = state.boards;
  if (action === "create") {
    assert.deepEqual(input, team);
    Object.assign(group, input, { applicants: [], members: [person("leader")] });
    state.created = true;
  } else if (action === "apply") {
    assert.deepEqual(input, { team_id: group.id, note });
    group.applicants = [{ ...person("member"), note: input.note, application_id: key(9) }];
    state.applied = true;
  } else {
    assert.equal(action, "accept");
    assert.deepEqual(input, {
      team_id: group.id,
      user_id: accounts.member.id,
      application_id: key(9),
    });
    group.applicants = [];
    group.members.push(person("member"));
    group.recruitment_open = false;
    group.remaining = 0;
    state.accepted = true;
  }
}

function submit(state, input) {
  assert.deepEqual(input, project);
  assert(state.accepted && state.index === 2);
  const { projects, group } = state.boards;
  projects.data.entries.unshift({
    ...input,
    id: key(7),
    team_id: group.id,
    by: group.name,
    members: group.members,
    mine: true,
    updated_at: state.event.home.as_of,
  });
  state.submitted = true;
}

function judge(state, { action, input }) {
  assert.equal(state.index, 3);
  const contest = state.boards.contest;
  if (action === "score") {
    const { entry_id, scores } = input;
    assert(!state.scores[entry_id]);
    assert(state.boards.projects.data.entries.some((item) => item.id === entry_id));
    for (const { id, max } of contest.config.criteria) {
      assert(Number.isInteger(scores[id]) && scores[id] >= 0 && scores[id] <= max);
    }
    state.scores[entry_id] = scores;
  } else {
    assert.equal(action, "publish");
    assert.deepEqual(input, {});
    assert.equal(rankings(state).filter((item) => item.rank).length, 2);
    contest.data.published_at = state.event.home.as_of;
  }
}

const order = [
  ["leader", "team", "create"],
  ["member", "team", "apply"],
  ["leader", "team", "accept"],
  ["leader", "projects", "submit"],
  ["judge", "contest", "score"],
  ["judge", "contest", "score"],
  ["host", "contest", "publish"],
];

function respond(state, { method, path, role, body }) {
  if (method === "GET" && path === root + state.boards.projects.id + "/files")
    return { json: { files: [] } };
  if (method !== "POST" || !path.endsWith("/actions")) return;
  const packet = ActivityAction.parse(body);
  const [actor, board, action] = order[state.cursor];
  const item = state.boards[board];
  assert.deepEqual([role, path, packet.action], [actor, root + item.id + "/actions", action]);
  if (board === "team") formTeam(state, packet);
  else if (board === "projects") submit(state, packet.input);
  else judge(state, packet);
  state.cursor++;
  item.version++;
  return { json: state.activities(role).find((a) => a.id === item.id) };
}

export async function prepare() {
  const state = await stage([1, 2, 3, 4]);
  state.boards = venue(state);
  state.list = state.activities;
  state.rival = otherGroup();
  state.boards.team.data.teams.push(state.rival.group);
  state.activities = (role) => roles(state, role);
  state.respond = (call) => respond(state, call);
  state.cursor = 0;
  state.scores = {};
  return state;
}

export function build(state) {
  assert.equal(state.cursor, 3);
  advance(state, 2);
  state.boards.projects.data.entries.push(state.rival.entry);
}

export function demo(state) {
  assert.equal(state.cursor, 4);
  advance(state, 3);
}
