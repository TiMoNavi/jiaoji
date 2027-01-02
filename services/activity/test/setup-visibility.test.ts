import { randomUUID } from "node:crypto";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import { afterAll, beforeAll, it, expect } from "vitest";
import { createActivityApi } from "../src/public";
import { createActivityService } from "../src/service";
import { audienceContest, cardRoom, type CardRoom, session, task } from "./fixtures/activity-cards";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

function visit(room: CardRoom) {
  const { id: event_id, host, service, reader, viewer } = room;
  const api = createActivityApi(
    db,
    room.signups,
    service.report,
    { gates: room.gateLookup },
    () => new Date(room.now),
  );
  const listed = async (user = room.reporter, purpose?: "assistant") =>
    (await service.list(user, event_id, purpose)).items.map((item) => item.kind);
  const kinds = async () => (await reader.enabledKinds({ event_id })).kinds;
  const modules = async () => (await reader.home(viewer())).modules.map((item) => item.kind);
  const pool = async () => (await api.pool({ event_id, scope: "checked_in" })).ids;
  const ask = (name: string) =>
    room.tools
      .find((tool) => tool.definition.name === name)!
      .run(
        { userId: host, conversationId: randomUUID(), turn: 1 },
        {},
        { emitUi: async () => randomUUID() },
      );
  return { api, listed, kinds, modules, pool, ask };
}

it("管理摘要按参加者可见范围核对抽奖，区分缺任务和只关闭打卡", async () => {
  const room = cardRoom(db);
  const { api } = visit(room);
  const source = await room.add("tasks");
  const prize = { id: randomUUID(), name: "手绘书签", count: 1 };
  const draw = await room.add(
    "lottery",
    { prizes: [prize], min_tasks: 1 },
    { completions: source.id },
  );
  async function check(expected: string[]) {
    const status = await api.presetStatus({
      event_id: room.id,
      user_id: room.host,
      template_id: "custom",
    });
    const visible = status.activities.filter((item) => item.open && item.configured);
    expect(visible.map((item) => item.kind)).toEqual(expected);
    const { modules } = await room.reader.home(room.viewer());
    expect(modules.filter((item) => item.status !== "closed").map((item) => item.kind)).toEqual(
      expected,
    );
    return status;
  }
  const missing = await check([]);
  expect(missing.activities.map((item) => item.configured)).toEqual([false, false]);
  expect(missing.issues).toMatchObject([
    { activity_id: source.id, field: "tasks" },
    { activity_id: draw.id, field: "links", message: expect.stringContaining(source.title) },
  ]);
  await room.configure(source.id, 0, { tasks: [task("self")], closes_at: null });
  expect((await check(["tasks", "lottery"])).issues).toEqual([]);
  await room.setOpen(source.id, 1, false);
  const closed = await check(["lottery"]);
  expect(closed.activities.map((item) => item.configured)).toEqual([true, true]);
  expect(closed.issues).toMatchObject([{ activity_id: draw.id, field: "links" }]);
});

it("主办方保留设置入口，空板块和接入未配置打卡的抽奖对成员、助手和卡片都不可见", async () => {
  const room = cardRoom(db);
  const { listed, kinds, modules, ask } = visit(room);
  const stamp = await room.add("tasks");
  const prize = { id: randomUUID(), name: "编织篮", count: 1 };
  const linked = await room.add(
    "lottery",
    { prizes: [prize], min_tasks: 1 },
    { completions: stamp.id },
  );
  const empty = await room.add("lottery");
  const board = await room.add("schedule");
  for (const kind of ["article", "survey", "poll", "contest"] as const) await room.add(kind);
  expect(await listed(room.host)).toHaveLength(8);
  expect(await listed()).toEqual([]);
  expect(await listed(room.host, "assistant")).toEqual([]);
  expect(await kinds()).toEqual([]);
  expect(await modules()).toEqual([]);
  expect((await room.reader.cards(room.viewer())).items).toEqual([]);
  expect(await ask("activity_games")).toMatchObject({ tasks: [], lotteries: [] });
  expect(await ask("activity_contest")).toMatchObject({ contests: [] });
  await expect(room.service.query(room.staff, room.id, stamp.id, "people")).rejects.toMatchObject({
    code: "conflict",
  });
  await expect(
    room.act(room.host, linked.id, "draw", { prize_id: prize.id }),
  ).rejects.toMatchObject({ code: "conflict" });
  await expect(
    room.act(room.reporter, board.id, "favorite", { item_id: randomUUID(), on: true }),
  ).rejects.toMatchObject({ code: "conflict" });
  await room.configure(stamp.id, 0, { tasks: [task("self")], closes_at: null });
  expect(await listed()).toEqual(["tasks", "lottery"]);
  expect(await listed(room.host, "assistant")).toEqual(["tasks", "lottery"]);
  expect(await kinds()).toEqual(["tasks", "lottery"]);
  expect(await modules()).toEqual(["tasks", "lottery"]);
  expect(
    (await room.service.list(room.reporter, room.id)).items.map((item) => item.id),
  ).not.toContain(empty.id);
  expect(await ask("activity_games")).toMatchObject({ tasks: [{}], lotteries: [{}] });
});

it("论坛日程可留空，整场签到独立开放；填好日程后不必再次发布", async () => {
  const room = cardRoom(db);
  const { api, listed, kinds, modules, pool, ask } = visit(room);
  room.gate.template_id = "forum";
  const preset = await api.applyPreset({
    event_id: room.id,
    user_id: room.host,
    template_id: "forum",
  });
  const schedule = preset.activities.find((item) => item.kind === "schedule")!;
  expect(await listed()).toEqual(["checkin"]);
  expect(await listed(room.host, "assistant")).toEqual(["checkin"]);
  expect(await ask("activity_schedule")).toMatchObject({
    items: [],
    note: "这场活动没有开日程",
  });
  expect(await kinds()).toEqual(["checkin"]);
  expect(await modules()).toEqual(["checkin"]);
  expect(await pool()).toEqual([]);
  const item = session(room, "圆桌", 10, 60);
  await room.configure(schedule.id, 0, { items: [item] });
  expect(await listed()).toEqual(["schedule", "checkin"]);
  expect(await listed(room.host, "assistant")).toEqual(["schedule", "checkin"]);
  expect(await ask("activity_schedule")).toMatchObject({
    items: [{ title: item.title, location: item.location, status: "upcoming" }],
  });
  expect(await modules()).toEqual(["schedule", "checkin"]);
  expect(await kinds()).toEqual(["schedule", "checkin"]);
});

it("要求分场签到时，未选日程或没接入日程不能扫码、补签、查询名单或成为签到筛选来源", async () => {
  const room = cardRoom(db);
  const { api, listed, kinds, modules, pool } = visit(room);
  room.gate.template_id = "academic";
  const preset = await api.applyPreset({
    event_id: room.id,
    user_id: room.host,
    template_id: "academic",
  });
  const schedule = preset.activities.find((item) => item.kind === "schedule")!;
  const scan = preset.activities.find((item) => item.kind === "checkin")!;
  const loose = await room.add("checkin");
  expect(await modules()).toEqual([]);
  expect(await pool()).toBeNull();
  expect(await api.attendance({ event_id: room.id })).toEqual({ enabled: false, user_ids: [] });
  const item = session(room, "工作坊", 1, 12);
  await room.configure(schedule.id, 0, { items: [item] });
  expect(await kinds()).toEqual(["schedule"]);
  for (const row of [scan, loose]) {
    for (const name of ["code", "people"])
      await expect(room.service.query(room.host, room.id, row.id, name)).rejects.toMatchObject({
        code: "conflict",
      });
    await expect(
      room.act(room.host, row.id, "mark", { user_id: room.reporter, present: true }),
    ).rejects.toMatchObject({ code: "conflict" });
  }
  await room.configure(scan.id, 0, { item_id: item.id });
  expect(await listed()).toEqual(["schedule", "checkin"]);
  expect(await modules()).toEqual(["schedule", "checkin"]);
  expect(await pool()).toEqual([]);
  expect(await api.attendance({ event_id: room.id })).toEqual({ enabled: true, user_ids: [] });
  await room.act(room.host, scan.id, "mark", { user_id: room.reporter, present: true });
  expect(await pool()).toEqual([room.reporter]);
});

it("唯一评委重新入场后未公布比赛等待重新指定，历史公布成绩仍保留", async () => {
  const room = cardRoom(db);
  const { host, id, staff } = room;
  const { api, listed, kinds, modules, ask } = visit(room);
  const settings = { ...audienceContest, source: "members", scoring: "jury", judges: [staff] };
  const contest = await room.add("contest", settings);
  expect(await kinds()).toEqual(["contest"]);
  room.roles.set(staff, randomUUID());
  expect(await listed()).toEqual([]);
  expect(await modules()).toEqual([]);
  expect(await kinds()).toEqual([]);
  expect(await ask("activity_contest")).toMatchObject({ contests: [] });
  const status = () => api.presetStatus({ event_id: id, user_id: host, template_id: "custom" });
  expect(await status()).toMatchObject({
    activities: [{ id: contest.id, configured: false }],
    issues: [{ field: "judges" }],
  });
  const current = await room.view(host, contest.id);
  expect(current.config).toMatchObject({ judges: [] });
  await room.configure(contest.id, current.version, settings);
  expect(await modules()).toEqual(["contest"]);
  await room.act(host, contest.id, "publish");
  room.roles.delete(staff);
  expect(await listed()).toEqual(["contest"]);
  expect(await kinds()).toEqual(["contest"]);
  expect(await status()).toMatchObject({
    activities: [{ id: contest.id, configured: true }],
    issues: [],
  });
});

it("取消时停止扫码、补签、撤销和管理写入，原签到表仍可导出", async () => {
  const room = cardRoom(db);
  const { host, id, reporter, staff, admin, service, gate } = room;
  const scan = await room.add("checkin");
  const code = await service.query(host, id, scan.id, "code");
  await room.act(host, scan.id, "mark", { user_id: reporter, present: true });
  const original = await service.report(host, id);
  expect(original.tables.length).toBeGreaterThan(0);
  gate.status = "cancelled";
  await expect(room.act(room.other, scan.id, "scan", code)).rejects.toMatchObject({
    code: "conflict",
  });
  for (const user of [host, admin, staff]) {
    await expect(
      room.act(user, scan.id, "mark", { user_id: reporter, present: false }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      room.act(user, scan.id, "mark", { user_id: room.other, present: true }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(service.query(user, id, scan.id, "code")).rejects.toMatchObject({
      code: "conflict",
    });
  }
  await expect(room.add("team")).rejects.toMatchObject({ code: "conflict" });
  await expect(room.setOpen(scan.id, 0, false)).rejects.toMatchObject({ code: "conflict" });
  await expect(service.remove(host, id, scan.id)).rejects.toMatchObject({ code: "conflict" });
  await expect(service.list(reporter, id)).rejects.toMatchObject({ code: "not_found" });
  await expect(room.reader.cards(room.viewer())).rejects.toMatchObject({ code: "not_found" });
  expect(await visit(room).kinds()).toEqual([]);
  expect((await service.report(host, id)).tables).toEqual(original.tables);
});

it("请求进入时已发布，真正拿到场次锁时已取消，管理者也不能沿用活动结束后的补签特例", async () => {
  const room = cardRoom(db);
  const scan = await room.add("checkin");
  const service = createActivityService(
    db,
    () => room.now,
    async () => new Map(),
    room.signups,
    {
      gates: room.gateLookup,
      lockedGate: async () => ({ ...room.gate, status: "cancelled" }),
    },
  );
  await expect(
    service.act(room.host, room.id, scan.id, {
      action: "mark",
      input: { user_id: room.reporter, present: true },
      request_id: randomUUID(),
    }),
  ).rejects.toMatchObject({ code: "conflict" });
  expect((await room.view(room.host, scan.id)).data).toMatchObject({ present: [] });
});
