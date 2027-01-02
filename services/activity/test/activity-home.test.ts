import { randomUUID } from "node:crypto";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import { ACTIVITY_CARD_QUERIES } from "@jiaoji/schema";
import { afterAll, beforeAll, it, expect } from "vitest";
import {
  at,
  audienceContest,
  cardRoom,
  session,
  submitted,
  task,
  type CardRoom,
} from "./fixtures/activity-cards";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

async function conference(room: CardRoom) {
  const early = session(room, "共同", -45, -5);
  const hallA = session(room, "甲厅", -5, 15);
  const hallB = session(room, "乙厅", -5, 15);
  const nextA = session(room, "甲厅", 15, 30);
  const nextB = session(room, "乙厅", 15, 30);
  const talk = { ...session(room, "乙厅", 40, 60), speaker: "讲者 <guest@example.invalid>" };
  const items = [nextA, early, talk, hallA, nextB, hallB];
  const schedule = await room.add("schedule", { items });
  const checkin = await room.add("checkin", { item_id: hallB.id }, { sessions: schedule.id });
  return { early, hallA, hallB, nextA, nextB, talk, items, schedule, checkin };
}

it("未发布也能按本人会场取当前和下一项，收藏不等于签到，调整地点后立即换厅", async () => {
  const room = cardRoom(db);
  const { reader, viewer, reporter, host } = room;
  const { schedule, hallA, hallB, nextA, nextB, checkin, items } = await conference(room);
  room.published.clear();
  await room.act(reporter, schedule.id, "favorite", { item_id: hallA.id, on: true });
  const first = ACTIVITY_CARD_QUERIES.home.output.parse(await reader.home(viewer()));
  expect(first.schedule.current).toMatchObject({ target_id: hallA.id, favorite: true });
  expect(first.schedule.next?.target_id).toBe(nextA.id);
  expect(first.modules.find((item) => item.kind === "checkin")).toMatchObject({
    checked_in: false,
    actions: ["scan"],
  });
  await room.act(host, checkin.id, "mark", { user_id: reporter, present: true });
  const second = await reader.home(viewer());
  expect(second.schedule.current?.target_id).toBe(hallB.id);
  expect(second.schedule.next?.target_id).toBe(nextB.id);
  expect(second.modules.find((item) => item.kind === "checkin")).toMatchObject({
    checked_in: true,
    status: "completed",
  });
  await room.configure(schedule.id, 0, {
    items: items.map((item) => (item.id === hallB.id ? { ...item, location: "新乙厅" } : item)),
  });
  expect((await reader.home(viewer())).schedule.current?.location).toBe("新乙厅");
  expect((await reader.home({ ...viewer(), track: "甲厅" })).schedule.current?.target_id).toBe(
    hallA.id,
  );
  expect(room.publishedUserIds).not.toHaveBeenCalled();
});

it("会前两项、空档和结束回顾按真实时间，关闭日程不再有环节卡或分场签到操作", async () => {
  const room = cardRoom(db);
  const { reader, viewer } = room;
  const { schedule, early, hallB, nextB, talk } = await conference(room);
  const visit = () => reader.home({ ...viewer(), track: "乙厅" });
  const start = room.now.getTime();
  room.now.setTime(start - 90 * 60_000);
  expect((await visit()).schedule.upcoming.map((item) => item.target_id)).toEqual([
    hallB.id,
    nextB.id,
  ]);
  room.now.setTime(start);
  const live = await reader.cards({ ...viewer(), track: "乙厅" });
  expect(live.items.map((item) => item.target_id)).toEqual([hallB.id, nextB.id, talk.id]);
  expect(JSON.stringify(live)).not.toContain("guest@example.invalid");
  expect(JSON.stringify(live)).not.toContain(early.id);
  room.now.setTime(start + 30 * 60_000);
  expect((await visit()).schedule).toMatchObject({ current: null, next: { target_id: talk.id } });
  room.gate.ends_at = at(room, 0);
  const past = await visit();
  expect(past.schedule).toMatchObject({
    current: null,
    next: null,
    previous: { target_id: nextB.id },
  });
  expect((await reader.cards(viewer())).items).toEqual([]);
  room.gate.ends_at = null;
  await room.setOpen(schedule.id, 0, false);
  const closed = await visit();
  expect(closed.schedule).toMatchObject({
    current: null,
    next: null,
    upcoming: [],
    previous: null,
  });
  expect(closed.modules.find((item) => item.kind === "checkin")?.actions).toEqual([]);
  expect((await reader.cards(viewer())).items).toEqual([]);
});

async function expectPrivate(room: CardRoom, code: string, home: unknown, cards: unknown) {
  const { reader, viewer, other, host } = room;
  const exposed = JSON.stringify([
    home,
    cards,
    await reader.home(viewer(host)),
    await reader.cards(viewer(host)),
  ]);
  for (const value of [
    other,
    code,
    "codes",
    "progress",
    "present",
    "winners",
    "secret",
    "admission_id",
  ])
    expect(exposed).not.toContain(value);
}

it("打卡和抽奖只含本人进度，现场人员的口令与签到名册都不能进卡片或主页", async () => {
  const room = cardRoom(db);
  const { reader, viewer, other, staff, host } = room;
  const tasks = [task("self"), task("code"), task("organizer")];
  const stamp = await room.add("tasks", { tasks, closes_at: null });
  const scan = await room.add("checkin");
  const lottery = await room.add(
    "lottery",
    { prizes: [{ id: randomUUID(), name: "彩纸", count: 1 }], min_tasks: 1 },
    { attendees: scan.id, completions: stamp.id },
  );
  await room.act(host, scan.id, "mark", { user_id: other, present: true });
  await room.act(other, stamp.id, "complete", { task_id: tasks[0]!.id });
  const view = await room.view(staff, stamp.id);
  if (view.kind !== "tasks" || !view.data.codes) throw Error("未取得现场人员的测试口令");
  const code = view.data.codes[tasks[1]!.id]!;
  expect(code).toBeTruthy();
  const home = await reader.home(viewer(staff));
  const cards = await reader.cards(viewer(staff));
  expect(cards.items.map((item) => item.actions)).toEqual([
    ["complete"],
    ["enter_code"],
    ["ask_staff"],
  ]);
  expect(home.modules.find((item) => item.kind === "tasks")).toMatchObject({ done: 0, total: 3 });
  expect(home.modules.find((item) => item.kind === "lottery")).toMatchObject({
    activity_id: lottery.id,
    eligible: false,
  });
  await expectPrivate(room, code, home, cards);
  expect(
    (await reader.home(viewer(other))).modules.find((item) => item.kind === "lottery")?.eligible,
  ).toBe(true);
  expect((await reader.cards(viewer(other))).items).toHaveLength(2);
  await room.setOpen(stamp.id, 0, false);
  expect((await reader.cards(viewer(staff))).items).toEqual([]);
});

it("活动未到比赛时间不提前投票，本人不能投自己的项目，到期或上游关闭不再提供操作", async () => {
  const room = cardRoom(db);
  const { board } = await submitted(room);
  const contest = await room.add("contest", undefined, { entries: board.id });
  if (contest.kind !== "contest") throw Error("未创建比赛");
  const config = {
    ...contest.config,
    opens_at: at(room, 5),
    closes_at: at(room, 20),
    judges: [room.staff],
  };
  await room.configure(contest.id, 0, config);
  const status = async (user: string) =>
    (await room.reader.home(room.viewer(user))).modules.find((item) => item.kind === "contest");
  expect(await status(room.other)).toMatchObject({ status: "upcoming", opens_at: config.opens_at });
  room.now.setTime(Date.parse(config.opens_at));
  expect((await status(room.leader))?.actions).not.toContain("vote");
  expect((await status(room.other))?.actions).toContain("vote");
  expect((await status(room.staff))?.actions).toContain("score");
  room.gate.ends_at = at(room, 0);
  expect((await status(room.other))?.actions).not.toContain("vote");
  expect((await status(room.staff))?.actions).toContain("score");
  room.gate.ends_at = null;
  await room.setOpen(board.id, 0, false);
  expect((await status(room.other))?.actions).not.toContain("vote");
  await room.setOpen(board.id, 1, true);
  room.now.setTime(Date.parse(config.closes_at));
  expect((await status(room.staff))?.actions).not.toContain("score");
});

it("提交资格跟本人组队和板块状态一致，不会替人签到或交件", async () => {
  const room = cardRoom(db);
  const { team, board } = await submitted(room);
  const { reader, viewer, leader, other } = room;
  const list = async (user: string) => (await reader.home(viewer(user))).modules;
  expect((await list(leader)).find((item) => item.kind === "board")).toMatchObject({
    submitted: true,
    status: "completed",
  });
  expect((await list(leader)).find((item) => item.kind === "team")).toMatchObject({ joined: true });
  expect((await list(other)).find((item) => item.kind === "board")?.actions).not.toContain(
    "submit",
  );
  await room.hide(team);
  const own = await list(leader);
  expect(own.find((item) => item.kind === "board")?.actions).not.toContain("submit");
  expect(JSON.stringify(own)).not.toContain(team.target_id);
  await room.setOpen(board.id, 0, false);
  expect((await list(other)).find((item) => item.kind === "board")).toMatchObject({
    status: "closed",
    actions: [],
  });
});

it("助手仅查询开启种类并去重，不依赖名单、个人资料或其他场次", async () => {
  const room = cardRoom(db);
  const { reader } = room;
  const one = await room.add("schedule", { items: [session(room, "甲", 10, 20)] });
  const two = await room.add("schedule", { items: [session(room, "乙", 10, 20)] });
  await room.add("team");
  await room.add("board");
  const current = () => reader.enabledKinds({ event_id: room.id });
  expect(await current()).toEqual({ kinds: ["schedule", "team", "board"] });
  await room.setOpen(one.id, 0, false);
  expect(await current()).toEqual({ kinds: ["schedule", "team", "board"] });
  await room.setOpen(two.id, 0, false);
  expect(await current()).toEqual({ kinds: ["team", "board"] });
  expect(await reader.enabledKinds({ event_id: randomUUID() })).toEqual({ kinds: [] });
  expect(room.publishedUserIds).not.toHaveBeenCalled();
});

it("签到选择的会场优先于另一厅更早的并行报告，提前结束不会把后续未开场次算进回顾", async () => {
  const room = cardRoom(db);
  const { schedule, hallB, nextA, nextB, items, checkin } = await conference(room);
  await room.act(room.host, checkin.id, "mark", { user_id: room.reporter, present: true });
  await room.configure(schedule.id, 0, {
    items: items.map((item) => (item.id === nextA.id ? { ...item, starts_at: at(room, 7) } : item)),
  });
  const now = await room.reader.home(room.viewer());
  expect(now.schedule.next?.target_id).toBe(nextB.id);
  room.gate.ends_at = at(room, 5);
  room.now.setTime(room.now.getTime() + 90 * 60_000);
  const past = await room.reader.home(room.viewer());
  expect(past.schedule.previous?.target_id).toBe(hallB.id);
});

it("任务说明不带链接或明写口令，无参与身份不出现完成操作", async () => {
  const room = cardRoom(db);
  const item = {
    ...task("code"),
    description: "现场口令：林间展会。资料 https://paper.example.invalid/doc",
  };
  await room.add("tasks", { tasks: [item], closes_at: at(room, 5) });
  const current = await room.reader.cards(room.viewer());
  expect(current.items).toMatchObject([{ kind: "task", verify: "code", actions: ["enter_code"] }]);
  for (const text of ["林间展会", "https:", "example.invalid"])
    expect(JSON.stringify(current)).not.toContain(text);
  expect((await room.reader.cards(room.viewer(room.host))).items).toEqual([]);
  room.now.setTime(room.now.getTime() + 5 * 60_000);
  expect((await room.reader.cards(room.viewer())).items).toEqual([]);
  const status = (await room.reader.home(room.viewer())).modules[0];
  expect(status).toMatchObject({ status: "readonly", actions: ["view"] });
});

it("七个普通入口不依赖主办方新建的顺序，关闭保留位置且不输出旧进度", async () => {
  const room = cardRoom(db);
  await room.add("lottery", {
    prizes: [{ id: randomUUID(), name: "拼贴画", count: 1 }],
    min_tasks: 1,
  });
  await room.add("team");
  const scan = await room.add("checkin");
  await room.add("schedule", { items: [session(room, "会场", 10, 20)] });
  await room.add("tasks", { tasks: [task("self")], closes_at: null });
  await room.add("contest", { ...audienceContest, source: "members" });
  await room.add("board");
  await room.act(room.host, scan.id, "mark", { user_id: room.reporter, present: true });
  await room.setOpen(scan.id, 0, false);
  const home = await room.reader.home(room.viewer());
  expect(home.modules.map((item) => item.kind)).toEqual([
    "schedule",
    "checkin",
    "team",
    "board",
    "contest",
    "tasks",
    "lottery",
  ]);
  expect(home.modules[1]).toEqual({
    kind: "checkin",
    status: "closed",
    activity_id: scan.id,
    title: scan.title,
    actions: [],
  });
});
