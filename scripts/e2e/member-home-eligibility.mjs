import { randomUUID } from "node:crypto";
import { draft, join, publish, send } from "./registration-client.mjs";
import { act, create, edit, section, verify } from "./onsite-client.mjs";

async function venue({ host, member, peer }) {
  const base = await draft(host, "纸灯实验室", "open");
  await send(host, base.path, "PATCH", 200, {
    kind: "hackathon",
    starts_at: new Date(Date.now() - 600_000).toISOString(),
  });
  const event = await publish(base);
  await join(event, member, "active");
  await join(event, peer, "active");
  return { ...event, member, peer, admin: host };
}

function item(page, kind) {
  return page.slots.find((entry) => entry.kind === kind);
}

async function hiring(room, home) {
  const { member, peer } = room;
  const teams = await create(room, "team", { config: { max_size: 2, closes_at: null } });
  const { my_team_id: team_id } = await act(member, teams, "create", {
    name: "纸灯队",
    recruiting: "想找搭档",
  });
  async function path(via) {
    const page = await home(room);
    const { recommend } = page;
    verify(page.current_phase === "team" && recommend.state === "locked", "没有锁住找人");
    verify(
      recommend.via === via && recommend.return_to?.via === via,
      "找人方向或返回位置与招募条件不符",
    );
    verify(
      item(page, "team").activity.can_find_teammates === (via === "team"),
      "组队入口与找人方向不符",
    );
  }
  await path("discover");
  await act(member, teams, "update", { team_id, gaps: ["纸雕"] });
  await path("team");
  await act(member, teams, "update", { team_id, gaps: [] });
  await path("discover");
  await act(member, teams, "update", { team_id, gaps: ["灯光"] });
  const result = await act(peer, teams, "apply", { team_id, note: "我会做纸灯" });
  const application_id = result.teams.find((row) => row.id === team_id).my_application.id;
  await act(member, teams, "accept", { team_id, user_id: peer.id, application_id });
  await path("discover");
}

async function halls(room, home, session) {
  const items = ["东厅", "西厅"].map((track) => session(track, true));
  const schedule = await create(room, "schedule", { config: { items } });
  const future = item(await home(room, "东厅"), "schedule");
  verify(
    future.status === "available" && future.activity.actions.includes("favorite"),
    "未开始的日程不能提前收藏",
  );
  await act(room.member, schedule, "favorite", { item_id: items[0].id, on: true });
  const current = items.map(({ track, id }) => ({ ...session(track, false), id }));
  await edit(room.admin, schedule, { config: { items: current } });
  return { schedule, itemId: current[0].id };
}

async function windows(room, opens_at, { schedule, itemId }) {
  const task = { id: randomUUID(), title: "试灯", description: "亲手试灯", verify: "self" };
  const prize = { id: randomUUID(), name: "纸灯套件", count: 1 };
  const config = {
    checkin: { item_id: itemId },
    board: { closes_at: null },
    tasks: { tasks: [task], closes_at: null },
    lottery: { min_tasks: 1, prizes: [prize] },
  };
  const add = (kind, links = {}) =>
    create(room, kind, { links, config: { ...config[kind], opens_at } });
  const checkin = await add("checkin", { sessions: schedule.id });
  const board = await add("board");
  const tasks = await add("tasks");
  const lottery = await add("lottery", { attendees: checkin.id, completions: tasks.id });
  return { config, checkin, board, tasks, lottery, task, prize };
}

async function attempt(room, boards, status) {
  const { admin, member } = room;
  const { checkin, board, tasks, lottery, task, prize } = boards;
  await act(admin, checkin, "mark", { user_id: member.id, present: true }, status);
  await act(member, board, "submit", { title: "纸灯", summary: "灯罩结构", url: "" }, status);
  await act(member, tasks, "complete", { task_id: task.id }, status);
  await act(admin, lottery, "draw", { prize_id: prize.id }, status);
}

function unopened(page, boards, opensAt) {
  for (const kind of Object.keys(boards.config)) {
    const { status, activity } = item(page, kind);
    verify(status === "upcoming" && activity?.opens_at === opensAt, kind + " 待开放时间不符");
    verify(
      activity.actions.every((action) => action === "view"),
      kind + " 提前开放操作",
    );
  }
}

async function open(boards, admin) {
  const opens_at = new Date(Date.now() - 1_000).toISOString();
  for (const [kind, config] of Object.entries(boards.config)) {
    await edit(admin, boards[kind], { config: { ...config, opens_at } });
  }
}

async function statuses(room, home, boards) {
  const east = await home(room, "东厅");
  for (const kind of Object.keys(boards.config)) {
    verify(item(east, kind).status === "completed", kind + " 完成状态不符");
  }
  verify(item(east, "checkin").activity.checked_in, "东厅缺签到记录");
  const west = await home(room, "西厅");
  const other = item(west, "checkin");
  verify(other.status === "closed" && other.activity === null, "西厅沿用了东厅的签到记录");
  const peer = await home(room, "东厅", room.peer);
  verify(!item(peer, "checkin").activity.checked_in, "东厅替别人签到了");
  verify(item(peer, "lottery").activity.actions.includes("results"), "未中奖者无法看奖单");
}

async function icebreaker({ host, member }, home) {
  const base = await draft(host, "同桌问答", "open");
  await send(host, base.path, "PATCH", 200, {
    kind: "casual",
    starts_at: new Date(Date.now() - 600_000).toISOString(),
    settings: { plaza: { enabled: false } },
  });
  const room = { ...(await publish(base)), member, admin: host };
  await join(room, member, "active");
  async function check(status, progress) {
    const page = await home(room);
    const { main, current_phase } = page;
    verify(current_phase === "icebreak" && page.profile.state === "empty", "破冰前提不符");
    verify(
      main.button.target === "icebreaker" && main.button.label === "玩破冰问答",
      "破冰入口错误",
    );
    verify(item(page, "checkin").status === status, "签到状态不符");
    const target = status === "closed" ? "icebreaker" : "checkin";
    verify(main.steps[0].target === target && main.steps[0].progress === progress, "签到步骤不符");
    verify(
      main.steps
        .slice(1)
        .every((step) => step.target === "icebreaker" && step.progress === "suggested"),
      "不应假定已认识朋友或引向关闭的广场",
    );
  }
  await check("closed", "suggested");
  const checkin = await create(room, "checkin");
  await check("available", "pending");
  await act(host, checkin, "mark", { user_id: member.id, present: true });
  await check("completed", "done");
  await edit(host, checkin, { open: false });
  await check("closed", "suggested");
}

export async function verifyHomeEligibility(actors, home, session) {
  await section("休闲局破冰", () => icebreaker(actors, home));
  const room = await venue(actors);
  await section("招募与满员", () => hiring(room, home));
  const locations = await section("提前收藏", () => halls(room, home, session));
  const opensAt = new Date(Date.now() + 1800_000).toISOString();
  const boards = await windows(room, opensAt, locations);
  unopened(await home(room, "东厅"), boards, opensAt);
  await section("开放前拒绝", () => attempt(room, boards, 409));
  const root = room.path + "/phases";
  const { revision } = await send(room.admin, root);
  await send(room.admin, root + "/switch", "POST", 200, { revision, phase_id: "demo" });
  const advanced = await home(room, "东厅");
  verify(advanced.current_phase === "demo", "未能提前切换到路演");
  unopened(advanced, boards, opensAt);
  await section("提前切段仍拒绝", () => attempt(room, boards, 409));
  await open(boards, room.admin);
  await section("开放后操作", () => attempt(room, boards, 200));
  await statuses(room, home, boards);
}
