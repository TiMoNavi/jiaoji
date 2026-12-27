// 本机现场页面使用的虚构接口，浏览器测试只拦截这些板块和附件操作。
import assert from "node:assert/strict";
import { origin } from "./backend.mjs";
export const id = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const person = (n, display_name) => ({ user_id: id(n), display_name });
export const leader = person(1, "顾言"),
  member = person(2, "林禾");
export const when = "2031-09-16T05:12:00.000Z";

export const note = "可以负责路线试走和流程演示。";

function teamBoard(board) {
  const group = {
    id: id(3),
    leader_id: leader.user_id,
    name: "折线队",
    members: [leader],
    remaining: 1,
    recruitment_open: true,
    gaps: ["路线设计", "现场试走"],
    recruiting: "做一张第一次来展厅也能看懂的地图。",
  };
  const team = board(
    "team",
    "寻找队友",
    { max_size: 2, closes_at: null },
    { teams: [group], my_team_id: null, applied: [] },
  );
  return { group, team };
}
function contestBoard(board, projects) {
  const criteria = [
    { id: id(4), name: "实用性", max: 10 },
    { id: id(5), name: "完成度", max: 10 },
  ];
  const contest = board(
    "contest",
    "路演评审",
    { criteria, judges: [], tracks: ["设计"], audience_votes: 1, closes_at: null },
    {
      entries: [],
      my_votes: [],
      my_scores: {},
      published_at: null,
      results: null,
      is_judge: true,
    },
    { entries: projects.id },
  );
  return contest;
}
function funBoards(board, checkin) {
  const tasks = board(
    "tasks",
    "展厅打卡",
    {
      tasks: [
        task(13, "认识一位新人", "self"),
        task(14, "找到蓝色展台", "code"),
        task(15, "参加导览", "organizer"),
      ],
      closes_at: null,
    },
    { done: {} },
  );
  const lottery = board(
    "lottery",
    "纪念品抽奖",
    { prizes: [{ id: id(16), name: "城市地图手册", count: 2 }], min_tasks: 2 },
    { eligible: false, eligibility_reasons: ["还需完成 2 项打卡"], winners: [] },
    { attendees: checkin.id, completions: tasks.id },
  );
  return { tasks, lottery };
}
export function fixture(home) {
  const board = (kind, title, config, data, links = {}) => ({
    id: home.slots.find((slot) => slot.kind === kind).activity.activity_id,
    kind,
    title,
    config,
    data,
    links,
    open: true,
    version: 1,
  });

  const { group, team } = teamBoard(board);
  const { projects, solo } = submissionBoards(board, team);
  const contest = contestBoard(board, projects);
  const { agenda, checkin } = sessionBoards(board);
  const { tasks, lottery } = funBoards(board, checkin);
  const items = [team, projects, solo, contest, agenda, checkin, tasks, lottery];
  const list = { items, role: "member", participant: true, onsite: false };
  return {
    group,
    team,
    projects,
    solo,
    contest,
    agenda,
    checkin,
    tasks,
    lottery,
    list,
    files: [],
    ticket: 0,
    attempts: 0,
    root: "/api/events/" + home.event_id + "/activities",
  };
}
function session(n, title, track) {
  return {
    id: id(n),
    title,
    track,
    location: "二楼",
    speaker: n === 11 ? "方朔" : "唐叶",
    description: "",
    starts_at: "2031-09-16T05:00:00Z",
    ends_at: "2031-09-16T06:00:00Z",
  };
}
const task = (n, title, verify) => ({ id: id(n), title, verify, description: "" });
function decide(state, action, input) {
  const { team, group } = state;
  if (action === "create") {
    assert.deepEqual(input.gaps, ["路线设计", "现场试走"]);
    Object.assign(group, input, { applicants: [] });
    team.data.my_team_id = group.id;
    return;
  }
  assert.equal(input.team_id, group.id);
  if (action === "leave") {
    assert.equal(group.hidden, true);
    team.data = { teams: [], applied: [], my_team_id: null };
    return;
  }
  if (action === "apply") {
    assert.equal(input.note, note);
    team.data.applied = [group.id];
  } else if (action === "accept") {
    assert.equal(input.application_id, id(9));
    assert.equal(input.user_id, member.user_id);
    group.applicants = [];
    group.members.push(member);
    group.remaining = 0;
    group.recruitment_open = false;
  } else {
    assert.equal(action, "withdraw");
    team.data.applied = [];
  }
}

function apply(state, activity, { action, input, request_id }) {
  assert.match(request_id, /^[0-9a-f-]{36}$/u);
  const { data, kind } = activity;
  if (kind === "team") decide(state, action, input);
  else if (kind === "board") {
    assert.equal(action, "submit");
    assert.deepEqual(input.gaps, data.by_team ? ["两位试走者", "海报排版"] : []);
    data.entries = [
      {
        ...input,
        id: data.by_team ? id(7) : id(36),
        mine: true,
        updated_at: when,
        team_id: data.by_team ? state.group.id : null,
        by: data.by_team ? state.group.name : leader.display_name,
        members: data.by_team ? state.group.members : [leader],
      },
    ];
  } else if (action === "score") {
    assert.equal(input.entry_id, id(6));
    assert.deepEqual(input.scores, { [id(4)]: 8, [id(5)]: 0 });
    data.my_scores[id(6)] = input.scores;
  } else if (action === "vote") {
    assert.equal(input.entry_id, id(6));
    data.my_votes = input.on ? [id(6)] : [];
  } else if (action === "favorite") {
    data.favorites.push(input.item_id);
    data.conflicts = data.favorites;
  } else {
    assert.equal(action, "complete");
    if (input.task_id === id(14)) assert.equal(input.code, "蓝桥");
    data.done[input.task_id] = when;
  }
  return activity;
}

function files(route, state, path) {
  const root = state.root + "/" + state.projects.id;
  if (path === root + "/files") return route.fulfill({ json: { files: state.files } });
  if (path === state.root + "/" + state.solo.id + "/files")
    return route.fulfill({ json: { files: [] } });
  if (path === root + "/entries/" + id(7) + "/files") {
    state.ticket++;
    return route.fulfill({
      json: { id: id(18 + state.ticket), url: origin + "/api/activity-example/upload", fields: {} },
    });
  }
  if (path === "/api/activity-example/upload")
    return route.fulfill({ status: state.ticket === 1 ? 503 : 204 });
  assert.equal(path, root + "/files/" + id(20) + "/complete");
  if (!state.attempts++)
    return route.fulfill({
      status: 503,
      json: { error: { code: "unavailable", message: "检查服务暂时不可用，请重试。" } },
    });
  state.files = [
    {
      id: id(20),
      entry_id: id(7),
      name: "导览说明.txt",
      size: 17,
      uploader_name: leader.display_name,
      team_name: state.group.name,
      created_at: when,
      removable: true,
      superseded: false,
    },
  ];
  return route.fulfill({ json: {} });
}

export async function intercept(page, state) {
  await page.route("**/api/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname;
    if (path === state.root) {
      if (state.waiting) await state.waiting;
      if (state.denied)
        return route.fulfill({
          status: 403,
          json: { error: { code: "forbidden", message: "已无本场活动访问权限。" } },
        });
      return route.fulfill({ json: state.list });
    }
    if (path.startsWith(state.root + "/") && path.endsWith("/actions")) {
      const activity = state.list.items.find(
        (item) => path === state.root + "/" + item.id + "/actions",
      );
      assert.ok(activity);
      return route.fulfill({ json: apply(state, activity, request.postDataJSON()) });
    }
    if (path.startsWith(state.root + "/") || path === "/api/activity-example/upload")
      return files(route, state, path);
    assert.equal(request.method(), "GET");
    return route.fallback();
  });
}

function submissionBoards(board, team) {
  const projects = board(
    "board",
    "作品看板",
    { closes_at: null },
    { entries: [], by_team: true },
    { teams: team.id },
  );
  const solo = {
    ...projects,
    id: id(8),
    title: "个人作品",
    links: {},
    data: { by_team: false, entries: [] },
  };

  return { projects, solo };
}
function sessionBoards(board) {
  const agenda = board(
    "schedule",
    "分会场日程",
    { items: [session(11, "无障碍设计", "A 厅"), session(12, "开放地图分享", "B 厅")] },
    { favorites: [id(11)], conflicts: [] },
  );
  const checkin = board(
    "checkin",
    "A 厅签到",
    { item_id: id(11) },
    { checked_in_at: when, source: "staff" },
    { sessions: agenda.id },
  );

  return { agenda, checkin };
}
