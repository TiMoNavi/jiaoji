import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { afterAll, beforeAll, expect, it } from "vitest";
import { delayedCards, lotteryConfig } from "./fixtures/opening-time";
import { at } from "./fixtures/activity-cards";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
}, 60_000);
afterAll(async () => storage?.pg.close());

it("改期后项目和打卡退出发现，旧卡无法操作，也不提前核验原作者发布状态", async () => {
  const room = await delayedCards(db);
  const old = room.before.items.filter((card) => card.kind === "project" || card.kind === "task");
  expect(old).toHaveLength(2);
  const references = old.map(({ kind, activity_id, target_id, source_version }) => ({
    kind,
    activity_id,
    target_id,
    source_version,
  }));
  const cards = () => room.reader.cards(room.viewer());
  room.publishedUserIds.mockClear();
  expect((await cards()).items.every((card) => card.kind === "team")).toBe(true);
  expect(room.publishedUserIds).toHaveBeenCalledWith({ ids: [room.reporter] });
  expect((await room.reader.cards({ ...room.viewer(), references })).items).toEqual([]);
  room.begin();
  const active = (await cards()).items;
  expect(active.find((item) => item.kind === "project")).toMatchObject({ author_id: room.leader });
  expect(active.find((item) => item.kind === "task")).toMatchObject({ actions: ["enter_code"] });
  expect((await room.reader.cards({ ...room.viewer(), references })).items).toEqual([]);
});

it("推荐按服务时钟取签到范围和作品，不更改管理复盘或抹掉历史", async () => {
  const room = await delayedCards(db);
  const event_id = room.id;
  const pool = () => room.api.pool({ event_id, scope: "checked_in" });
  const projects = () => room.api.projects({ event_id });
  expect(await pool()).toEqual({ ids: null });
  expect(await projects()).toEqual({ items: [] });
  expect(await room.api.attendance({ event_id })).toMatchObject({
    enabled: true,
    user_ids: [room.leader],
  });
  const other = await room.add("checkin");
  expect(await pool()).toEqual({ ids: [] });
  await room.act(room.host, other.id, "mark", { user_id: room.reporter, present: true });
  expect(await pool()).toEqual({ ids: [room.reporter] });
  room.begin();
  expect((await pool()).ids?.sort()).toEqual([room.reporter, room.leader].sort());
  expect((await projects()).items).toHaveLength(1);
});

it("助手收起未到时间的入口，不能提前返回任务口令指引、抽奖资格或改期中的作品", async () => {
  const room = await delayedCards(db);
  await room.add("lottery", { ...lotteryConfig, opens_at: at(room, 1) });
  const kinds = async () => (await room.reader.enabledKinds({ event_id: room.id })).kinds;
  for (const kind of ["tasks", "checkin", "lottery", "board"])
    expect(await kinds()).not.toContain(kind);
  expect(await room.ask("activity_games")).toMatchObject({
    tasks: [],
    lotteries: [],
    note: "当前没有打卡任务或抽奖可参加",
  });
  expect(await room.ask("activity_projects")).toMatchObject({ projects: [] });
  expect(await room.ask("activity_contest")).toMatchObject({ contests: [{ open: false }] });
  room.begin();
  expect(await kinds()).toEqual(expect.arrayContaining(["tasks", "checkin", "lottery", "board"]));
  const games = await room.ask("activity_games");
  expect(games).not.toHaveProperty("note");
  expect(games).toMatchObject({
    tasks: [{ how: "输入现场公布的口令" }],
    lotteries: [{ eligible: true }],
  });
  expect(await room.ask("activity_projects")).toMatchObject({
    projects: [{ id: expect.any(String) }],
  });
  expect(await room.ask("activity_contest")).toMatchObject({ contests: [{ open: true }] });
  await room.setOpen(room.tasks.id, 1, false);
  expect(await room.ask("activity_games")).toMatchObject({ tasks: [] });
});
