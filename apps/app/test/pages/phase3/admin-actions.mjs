// 样例只模拟这次主办台走查提交的动作。开奖结果与评分为预置，不评估真实抽奖或计分算法。
import assert from "node:assert/strict";
import { ActivityAction } from "@jiaoji/schema";
import { accounts, key } from "./scenes/stage.mjs";

export const people = ["leader", "judge", "rival", "member"].map((role) => ({
  user_id: accounts[role].id,
  display_name: accounts[role].display_name,
}));

export const scanToken = "fictional2031";
export const sampleCode = "青桐";

// 模拟另一支队伍在主办方选好提交单位后交件。
export function submitSample({ boards, event }) {
  const { projects, group, contest, team } = boards;
  assert.equal(projects.links.teams, team.id);
  assert.equal(contest.links.entries, projects.id);
  const entry = { id: key(57), title: "会说话的展厅地图", by: group.name, mine: false };
  projects.data.entries = [
    {
      ...entry,
      members: group.members,
      team_id: group.id,
      gaps: [],
      url: "",
      summary: "用按键播放对应路线的指引。",
      updated_at: event.home.as_of,
    },
  ];
  contest.data.entries = [{ ...entry, track: "" }];
  contest.data.results = [
    {
      title: entry.title,
      by: entry.by,
      track: "",
      entry_id: entry.id,
      rank: null,
      score: null,
      judged_by: 0,
      votes: 0,
    },
  ];
}

export function scoreSample({ boards }) {
  const { config, data } = boards.contest;
  assert(config.judges.includes(accounts.judge.id));
  assert.equal(data.entries[0].track, "无障碍");
  Object.assign(data.results[0], { rank: 1, score: 18, judged_by: 1, votes: 2 });
}

function contestAction({ event }, { config, data }, action, input) {
  if (action === "assign") {
    const [entry] = data.entries;
    assert.deepEqual(input, { entry_id: entry.id, track: "无障碍" });
    assert(config.tracks.includes(input.track));
    data.results[0].track = entry.track = input.track;
    return;
  }
  assert.deepEqual(input, {});
  if (action === "publish") {
    assert.equal(data.published_at, null);
    assert.equal(data.results[0].rank, 1);
    data.published_at = event.home.as_of;
    return;
  }
  assert.equal(action, "unpublish");
  assert(data.published_at);
  data.published_at = null;
}

function prizeAction(state, { config, data }, action, input) {
  const prize = config.prizes[0];
  const winners = data.winners;
  if (action === "void") {
    assert.deepEqual(input, { user_id: accounts.leader.id });
    assert.equal(winners.length, 2);
    assert.equal(winners.shift().user_id, input.user_id);
    state.voided = input.user_id;
  } else {
    assert.equal(action, "draw");
    assert.deepEqual(input, { prize_id: prize.id });
    assert.equal(prize.count, 2);
    const candidates = state.voided ? people.slice(2, 3) : people.slice(0, 2);
    for (const { user_id, display_name } of candidates) {
      assert.notEqual(user_id, state.voided);
      assert(!winners.some((winner) => winner.user_id === user_id));
      winners.push({ prize_id: prize.id, user_id, name: display_name });
    }
    assert.equal(winners.length, prize.count);
  }
  data.remaining = winners.length === prize.count ? 0 : 1;
}

function taskMark({ data, config }, { user_id, task_id, done }, role) {
  assert.equal(role, "leader");
  assert.equal(user_id, accounts.judge.id);
  assert.equal(task_id, config.tasks.at(-1).id);
  const row = data.progress.find((person) => person.user_id === user_id);
  assert.equal(row.done.includes(task_id), !done);
  if (done) row.done.push(task_id);
  else row.done = row.done.filter((id) => id !== task_id);
}

function mark(state, item, input, role) {
  if (item.kind === "tasks") return taskMark(item, input, role);
  assert.equal(item.id, state.gate.id);
  const { user_id, present } = input;
  const source = role === "host" ? "owner" : "staff";
  assert.equal(user_id, accounts[role === "host" ? "rival" : "judge"].id);
  const rows = item.data.present;
  assert.equal(
    rows.some((row) => row.user_id === user_id),
    !present,
  );
  if (present) rows.push({ user_id, at: state.event.home.as_of, by: "organizer", source });
  else item.data.present = rows.filter((row) => row.user_id !== user_id);
}

function scan(state, item, input) {
  assert.equal(item.id, state.gate.id);
  assert(state.issued);
  assert.deepEqual(input, { token: scanToken });
  const user_id = accounts.member.id;
  const prior = item.data.present.find((row) => row.user_id === user_id);
  const at = prior?.at ?? state.event.home.as_of;
  if (!prior) item.data.present.push({ user_id, at, by: "scan", source: "scan" });
  return { ...item, data: { checked_in_at: at, source: "scan" } };
}

export function perform(state, item, { role, body }) {
  const { action, input, request_id } = ActivityAction.parse(body);
  assert(!state.requests.has(request_id), "两次独立操作不能复用同一个请求号");
  state.requests.add(request_id);
  if (role === "member") {
    assert.equal(action, "scan");
    return scan(state, item, input);
  }
  if (action === "mark") {
    assert(role === "host" || (role === "leader" && state.staff));
    mark(state, item, input, role);
  } else {
    assert.equal(role, "host");
    if (item.kind === "contest") contestAction(state, item, action, input);
    else {
      assert.equal(item.kind, "lottery");
      prizeAction(state, item, action, input);
    }
  }
  return item;
}
