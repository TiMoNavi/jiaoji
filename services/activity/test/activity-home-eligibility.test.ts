import { randomUUID } from "node:crypto";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import { ACTIVITY_CARD_QUERIES } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it } from "vitest";
import { contest } from "../src/contest";
import { at, cardRoom, session, submitted, task, type CardRoom } from "./fixtures/activity-cards";
import { makeTeam, project, recruitment } from "./fixtures/moderation";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

async function modules(room: CardRoom, user = room.reporter) {
  const result = await room.reader.home(room.viewer(user));
  return ACTIVITY_CARD_QUERIES.home.output.parse(result).modules;
}

it("只有本次入场的在队者能按空缺找人，清空缺口、满员或过期时与找人服务同步停用", async () => {
  const room = cardRoom(db);
  const { team, context } = await submitted(room);
  const { leader, other, reader } = room;
  const { activity_id: board, target_id: team_id } = team;
  const current = async (user = leader) =>
    (await modules(room, user)).find((item) => item.kind === "team");
  expect(await current(other)).toMatchObject({ joined: false, can_find_teammates: false });
  expect(await current()).toMatchObject({ joined: true, can_find_teammates: true });
  expect(room.publishedUserIds).not.toHaveBeenCalled();
  await room.act(leader, board, "update", { team_id, gaps: [] });
  expect(await current()).toMatchObject({ joined: true, can_find_teammates: false });
  await expect(reader.teamContext(context())).rejects.toMatchObject({ code: "conflict" });
  await room.act(leader, board, "update", { team_id, gaps: ["折纸"] });
  await room.act(other, board, "apply", { team_id, note: "一起折纸" });
  await room.act(leader, board, "accept", { team_id, user_id: other });
  expect(await current(other)).toMatchObject({ joined: true, can_find_teammates: true });
  await room.configure(board, 0, { max_size: 2, closes_at: null });
  expect(await current()).toMatchObject({ remaining: 0, can_find_teammates: false });
  await expect(reader.teamContext(context(other))).rejects.toMatchObject({ code: "conflict" });
  await room.configure(board, 1, { max_size: 3, closes_at: at(room, 2) });
  expect(await current()).toMatchObject({ remaining: 1, can_find_teammates: true });
  room.roles.set(other, randomUUID());
  expect(await current(other)).toMatchObject({ joined: false, can_find_teammates: false });
  room.now.setTime(Date.parse(at(room, 2)));
  expect(await current()).toMatchObject({ joined: true, can_find_teammates: false });
  await expect(reader.teamContext(context())).rejects.toMatchObject({ code: "conflict" });
});

it("整场结束、组队开关关闭或招募被撤下后，本人不能再从这支队伍找人", async () => {
  const room = cardRoom(db);
  const { team } = await submitted(room);
  const current = async () =>
    (await modules(room, room.leader)).find((item) => item.kind === "team");
  room.gate.ends_at = at(room, 0);
  expect(await current()).toMatchObject({ joined: true, can_find_teammates: false });
  room.gate.ends_at = null;
  await room.setOpen(team.activity_id, 0, false);
  expect(await current()).toMatchObject({ status: "closed", actions: [] });
  expect(await current()).not.toHaveProperty("can_find_teammates");
  await room.setOpen(team.activity_id, 1, true);
  expect(await current()).toMatchObject({ can_find_teammates: true });
  await room.hide(team);
  expect(await current()).toMatchObject({ joined: true, can_find_teammates: false });
  expect(JSON.stringify(await current())).not.toContain(team.target_id);
});

it("报告开始前可收藏日程，两张日程内同号环节的签到明确归属，关闭来源不留旧进度", async () => {
  const room = cardRoom(db);
  const item = session(room, "乙厅", 10, 20);
  const first = await room.add("schedule", { items: [{ ...item, track: "甲厅" }] });
  const second = await room.add("schedule", { items: [item] });
  const scan = await room.add("checkin", { item_id: item.id }, { sessions: second.id });
  const schedules = (await modules(room)).filter((row) => row.kind === "schedule");
  expect(schedules).toHaveLength(2);
  for (const row of schedules) {
    expect(row).toMatchObject({ status: "available", actions: ["view", "favorite"] });
  }
  await room.act(room.reporter, first.id, "favorite", { item_id: item.id, on: true });
  expect((await modules(room)).find((row) => row.activity_id === first.id)).toMatchObject({
    favorites: 1,
  });
  await room.act(room.host, scan.id, "mark", { user_id: room.reporter, present: true });
  const current = async () => (await modules(room)).find((row) => row.kind === "checkin");
  expect(await current()).toMatchObject({
    schedule_id: second.id,
    item_id: item.id,
    checked_in: true,
  });
  const elsewhere = await room.reader.home({ ...room.viewer(), track: "甲厅" });
  const outside = elsewhere.modules.find((row) => row.kind === "checkin");
  expect(outside).toMatchObject({ actions: [] });
  expect(outside).not.toHaveProperty("checked_in");
  await room.setOpen(second.id, 0, false);
  expect(await current()).toMatchObject({ status: "blocked", actions: [] });
  expect(await current()).not.toHaveProperty("checked_in");
  expect(await current()).not.toHaveProperty("schedule_id");
});

it("未中奖的人可看已抽出的奖单，首页仍不含获奖名单，撤销该奖后撤销结果入口", async () => {
  const room = cardRoom(db);
  const prize = { id: randomUUID(), name: "纸桥画册", count: 1 };
  const checkin = await room.add("checkin");
  const lottery = await room.add(
    "lottery",
    { prizes: [prize], min_tasks: 1 },
    { attendees: checkin.id },
  );
  await room.act(room.host, checkin.id, "mark", { user_id: room.other, present: true });
  const current = async () => (await modules(room)).find((row) => row.kind === "lottery");
  expect((await current())?.actions).not.toContain("results");
  await room.act(room.host, lottery.id, "draw", { prize_id: prize.id });
  expect(await current()).toMatchObject({
    won: false,
    eligible: false,
    actions: ["view", "results"],
  });
  expect(JSON.stringify(await current())).not.toContain(room.other);
  room.gate.ends_at = at(room, 0);
  expect(await current()).toMatchObject({ status: "readonly", actions: ["view", "results"] });
  room.gate.ends_at = null;
  await room.act(room.host, lottery.id, "void", { user_id: room.other });
  expect((await current())?.actions).not.toContain("results");
});

async function timedModules(room: CardRoom, opens_at: string) {
  const scan = await room.add("checkin", { item_id: null, opens_at });
  const board = await room.add("board", { closes_at: null, opens_at });
  const stamp = await room.add("tasks", { tasks: [task("self")], closes_at: null, opens_at });
  const prize = { id: randomUUID(), name: "折纸手册", count: 1 };
  const lottery = await room.add("lottery", { prizes: [prize], min_tasks: 1, opens_at });
  return { scan, board, stamp, lottery };
}

it("签到、交件、打卡和抽奖按本人可用时间判断，到点才显示操作，结束优先", async () => {
  const room = cardRoom(db);
  const opens_at = at(room, 10);
  const { board } = await timedModules(room, opens_at);
  room.now.setTime(Date.parse(opens_at) - 1);
  const waiting = await modules(room);
  expect(waiting.map((row) => row.kind)).toEqual(["checkin", "board", "tasks", "lottery"]);
  for (const row of waiting) {
    expect(row).toMatchObject({ status: "upcoming", opens_at });
    expect(row.actions.filter((action) => action !== "view")).toEqual([]);
  }
  expect(waiting[3]).toMatchObject({ eligible: false });
  room.gate.ends_at = at(room, 0);
  expect((await modules(room)).map((row) => row.status)).toEqual(Array(4).fill("readonly"));
  room.gate.ends_at = null;
  room.now.setTime(Date.parse(opens_at));
  const active = await modules(room);
  expect(active.map((row) => row.status)).toEqual(Array(4).fill("available"));
  expect(active[0]?.actions).toContain("scan");
  expect(active[1]?.actions).toContain("submit");
  expect(active[2]?.actions).toContain("complete");
  expect(active[3]).toMatchObject({ eligible: true });
  await room.act(room.reporter, board.id, "submit", project);
  expect((await modules(room))[1]).toMatchObject({ status: "completed", submitted: true });
});

it("报名时组队交件和比赛未到时间，整点再核对入队和作品条件", async () => {
  const room = cardRoom(db);
  const team = await room.add("team");
  const opens_at = at(room, 10);
  const board = await room.add("board", { opens_at, closes_at: null }, { teams: team.id });
  const contest = await room.add("contest", undefined, { entries: board.id });
  if (contest.kind !== "contest") throw Error("未创建比赛");
  const later = at(room, 20);
  await room.configure(contest.id, 0, { ...contest.config, scoring: "audience", opens_at: later });
  const progress = async () => (await modules(room)).slice(1);
  expect(await progress()).toMatchObject([
    { status: "upcoming", opens_at, actions: ["view"] },
    { status: "upcoming", opens_at: later, actions: ["view"] },
  ]);
  room.now.setTime(Date.parse(later));
  expect(await progress()).toMatchObject([
    { status: "blocked", actions: ["view"] },
    { status: "blocked", actions: ["view"] },
  ]);
});

it("延后作品开放时保留交件记录，比赛不能提前发出投票或评分入口", async () => {
  const room = cardRoom(db);
  const { board } = await submitted(room);
  const contest = await room.add("contest", undefined, { entries: board.id });
  if (contest.kind !== "contest") throw Error("未创建比赛");
  await room.configure(contest.id, 0, {
    ...contest.config,
    opens_at: at(room, 1),
    judges: [room.staff],
  });
  const opens_at = at(room, 5);
  await room.configure(board.id, 0, { opens_at, closes_at: at(room, 15) });
  room.now.setTime(Date.parse(at(room, 1)));
  const mine = (await modules(room, room.leader)).find((item) => item.kind === "board");
  expect(mine).toMatchObject({ status: "completed", submitted: true, actions: ["view"] });
  const judging = async () =>
    (await modules(room, room.staff)).find((item) => item.kind === "contest");
  expect(await judging()).toMatchObject({ status: "upcoming", opens_at, actions: ["view"] });
  room.now.setTime(Date.parse(opens_at));
  expect((await judging())?.actions).toEqual(["view", "vote", "score"]);
});

it("作品改期只准本人回看，手动关闭、重新入场和助手均不能借此查看", async () => {
  const room = cardRoom(db);
  const { leader, other, reporter, host } = room;
  const board = await room.add("board");
  await room.act(leader, board.id, "submit", project);
  await room.act(other, board.id, "submit", { ...project, title: "另一份作品" });
  await room.configure(board.id, 0, { opens_at: at(room, 5), closes_at: null });
  const entries = async (user: string, purpose?: "assistant") => {
    const { items } = await room.service.list(user, room.id, purpose);
    const view = items.find((row) => row.id === board.id);
    if (view?.kind !== "board") throw Error("未找到作品看板");
    return view.data.entries;
  };
  expect(await entries(leader)).toMatchObject([{ title: project.title, mine: true }]);
  expect(await entries(other)).toMatchObject([{ title: "另一份作品", mine: true }]);
  expect(await entries(reporter)).toEqual([]);
  expect(await entries(host)).toHaveLength(2);
  for (const user of [leader, host]) expect(await entries(user, "assistant")).toEqual([]);
  room.roles.set(leader, randomUUID());
  expect(await entries(leader)).toEqual([]);
  await room.setOpen(board.id, 1, false);
  expect(await entries(other)).toEqual([]);
});

it("团队作品改期只对同次入场、交件时和现在都在本队的队员保留记录", async () => {
  const room = cardRoom(db);
  const { leader, other, reporter, staff } = room;
  const { activity_id, target_id: team_id } = await makeTeam(room);
  const join = async (user_id: string) => {
    await room.act(user_id, activity_id, "apply", { team_id, note: "一起折纸" });
    await room.act(leader, activity_id, "accept", { team_id, user_id });
  };
  await join(other);
  await join(staff);
  const board = await room.add("board", undefined, { teams: activity_id });
  await room.act(leader, board.id, "submit", project);
  await room.configure(board.id, 0, { opens_at: at(room, 5), closes_at: null });
  const status = async (user: typeof leader) =>
    (await modules(room, user)).find((item) => item.activity_id === board.id);
  for (const user of [leader, other, staff]) {
    expect(await room.view(user, board.id)).toMatchObject({ data: { entries: [{ mine: true }] } });
    expect(await status(user)).toMatchObject({
      status: "completed",
      submitted: true,
      actions: ["view"],
    });
  }
  await join(reporter);
  await room.act(other, activity_id, "leave", { team_id });
  await room.act(other, activity_id, "create", { ...recruitment, name: "另一队" });
  room.roles.set(staff, randomUUID());
  await join(staff);
  for (const user of [reporter, other, staff]) {
    expect(await room.view(user, board.id)).toMatchObject({ data: { entries: [] } });
    expect(await status(user)).toMatchObject({
      status: "upcoming",
      submitted: false,
      actions: ["view"],
    });
  }
});

it("延后一个看板不影响同场按队伍、报名、手录或其他看板参赛的投票和评分", async () => {
  const room = cardRoom(db);
  const { board, team } = await submitted(room);
  await room.configure(board.id, 0, { opens_at: at(room, 5), closes_at: null });
  const other = await room.add("board");
  await room.act(room.leader, other.id, "submit", project);
  const settings = { ...contest.defaultConfig(), scoring: "combined", judges: [room.reporter] };
  const entrants = [{ id: randomUUID(), title: "飞鸟队" }];
  const matches = [
    await room.add("contest", { ...settings, source: "teams" }, { teams: team.activity_id }),
    await room.add("contest", { ...settings, source: "members" }),
    await room.add("contest", { ...settings, source: "manual", entrants }),
    await room.add("contest", { ...settings, source: "entries" }, { entries: other.id }),
  ];
  const home = await modules(room);
  for (const { id } of matches) {
    expect(home.find((item) => item.activity_id === id)?.actions).toEqual([
      "view",
      "vote",
      "score",
    ]);
    const view = await room.view(room.reporter, id);
    if (view.kind !== "contest") throw Error("未找到比赛");
    const entry_id = view.data.entries.find((entry) => !entry.mine)!.id;
    const scores = { [settings.criteria[0]!.id]: 8 };
    await room.act(room.reporter, id, "vote", { entry_id, on: true });
    const result = await room.act(room.reporter, id, "score", { entry_id, scores });
    expect(result.data).toMatchObject({ my_votes: [entry_id], my_scores: { [entry_id]: scores } });
  }
});
