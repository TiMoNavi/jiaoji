import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { BoardConfig, CheckinConfig, LotteryConfig, TasksConfig } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { activityActions } from "../src/db";
import { admin, guest, owner, peer, staff } from "./fixtures/conference";
import { exhibition } from "./fixtures/participant-room";
import { bridgeTasks } from "./fixtures/paper-bridge";
import { artist, base, host, project, projectFixture } from "./fixtures/project-samples";
import {
  closes_at,
  conflict,
  gathering,
  lotteryConfig,
  opening,
  opens_at,
  taskConfig,
} from "./fixtures/opening-time";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
}, 60_000);
afterAll(async () => storage?.pg.close());

const receipts = (id: string) =>
  db.select().from(activityActions).where(eq(activityActions.activityId, id));

it.each([
  { kind: "签到", schema: CheckinConfig, config: { item_id: null } },
  { kind: "作品", schema: BoardConfig, config: { closes_at } },
  { kind: "打卡", schema: TasksConfig, config: taskConfig },
  { kind: "抽奖", schema: LotteryConfig, config: lotteryConfig },
])("$kind 保留带时区的开放时间，兼容空值与旧配置", ({ schema, config }) => {
  expect(schema.parse(config)).toEqual(config);
  expect(schema.parse({ ...config, opens_at: null })).toEqual({ ...config, opens_at: null });
  expect(schema.parse({ ...config, opens_at })).toEqual({ ...config, opens_at });
  for (const invalid of ["", "2037-03-20T09:00:01", "明天上午"]) {
    expect(schema.safeParse({ ...config, opens_at: invalid }).success).toBe(false);
  }
});

it.each(["board", "tasks"] as const)(
  "%s 按同一时刻比较开关时间，等于或早于开放均不保存",
  async (kind) => {
    const scene = gathering(db);
    const row = await scene.add(kind, { ...taskConfig, opens_at });
    for (const until of [opening - 1, opening]) {
      const config = { ...taskConfig, opens_at, closes_at: new Date(until).toISOString() };
      await expect(scene.add(kind, config)).rejects.toMatchObject({ code: "validation_failed" });
      await expect(
        scene.service.update(owner, scene.id, row.id, { version: row.version, config }),
      ).rejects.toMatchObject({ code: "validation_failed" });
    }
    const { items } = await scene.service.list(owner, scene.id);
    expect(items).toMatchObject([{ version: row.version, config: { opens_at, closes_at } }]);
  },
);

it("签到开放前不发码、不扫码、不提前补记，整点同时开放", async () => {
  const room = gathering(db);
  const row = await room.add("checkin", { item_id: null, opens_at });
  room.time.millis = opening - 1;
  Object.assign(room.gate, { current_phase: "after" });
  for (const by of [staff, admin, owner]) {
    await expect(room.code(by, row.id)).rejects.toMatchObject(conflict);
    await expect(room.mark(by, row.id, guest)).rejects.toMatchObject(conflict);
  }
  await expect(room.scan(guest, row.id, "旧码")).rejects.toMatchObject(conflict);
  expect(await receipts(row.id)).toHaveLength(0);
  room.time.millis = opening;
  const { token } = await room.code(staff, row.id);
  await room.scan(guest, row.id, token);
  await room.mark(admin, row.id, peer);
  expect(await room.view(guest, row.id)).toMatchObject({ source: "scan" });
  expect(await room.view(peer, row.id)).toMatchObject({ source: "admin" });
});

it("推迟签到后阻断旧请求，允许撤销历史记录，重开后旧码不能复用", async () => {
  const room = gathering(db);
  const row = await room.checkin();
  const { token } = await room.code(staff, row.id);
  const request = randomUUID();
  const scan = () => room.scan(guest, row.id, token, request);
  await scan();
  await room.delay(row);
  await expect(scan()).rejects.toMatchObject(conflict);
  await expect(room.scan(peer, row.id, token)).rejects.toMatchObject(conflict);
  expect(await room.view(guest, row.id)).toMatchObject({ source: "scan" });
  await room.mark(admin, row.id, guest, false);
  room.time.millis = opening;
  await expect(room.scan(peer, row.id, token)).rejects.toMatchObject({ code: "validation_failed" });
  await room.scan(peer, row.id, (await room.code(owner, row.id)).token);
});

it("打卡口令、本人操作、现场确认均按开放到截止执行，管理员仍能在截止后补记", async () => {
  const room = gathering(db);
  const row = await room.add("tasks", { ...taskConfig, opens_at });
  room.time.millis = opening - 1;
  expect(await room.taskCode(row)).toBeUndefined();
  await expect(room.complete(row)).rejects.toMatchObject(conflict);
  for (const by of [admin, staff, owner])
    await expect(room.markTask(row, by)).rejects.toMatchObject(conflict);
  expect(await receipts(row.id)).toHaveLength(0);
  room.time.millis = opening;
  const code = await room.taskCode(row);
  expect(code).toBeTruthy();
  await room.act(peer, row.id, "complete", { task_id: bridgeTasks.code.id, code });
  await room.complete(row);
  await room.markTask(row, staff);
  room.time.millis = Date.parse(closes_at);
  expect(await room.taskCode(row)).toBeUndefined();
  await expect(room.complete(row)).rejects.toMatchObject(conflict);
  await room.markTask(row, admin, false);
  await room.markTask(row, admin);
});

it("调整打卡开放时间换口令，原确认及自助请求不能重放，仍可纠错", async () => {
  const room = gathering(db);
  const row = await room.add("tasks", taskConfig);
  const code = await room.taskCode(row);
  const receipt = randomUUID(),
    other = randomUUID();
  await room.markTask(row, admin, true, receipt);
  await room.complete(row, other);
  await room.delay(row);
  await expect(room.markTask(row, admin, true, receipt)).rejects.toMatchObject(conflict);
  await expect(room.complete(row, other)).rejects.toMatchObject(conflict);
  await room.markTask(row, admin, false);
  room.time.millis = opening;
  expect(await room.taskCode(row)).not.toBe(code);
  await expect(
    room.act(peer, row.id, "complete", { task_id: bridgeTasks.code.id, code }),
  ).rejects.toMatchObject({ code: "validation_failed" });
});

it("管理者不能提前开奖，整点方可抽；改期后保留中奖历史，允许旧奖项作废", async () => {
  const room = gathering(db);
  const row = await room.add("lottery", { ...lotteryConfig, opens_at });
  const request = randomUUID();
  room.time.millis = opening - 1;
  await expect(room.draw(row, request)).rejects.toMatchObject(conflict);
  expect(await room.view(guest, row.id)).toMatchObject({
    eligible: false,
    eligibility_reasons: [expect.stringContaining("尚未开放")],
  });
  expect(await room.view(admin, row.id)).toMatchObject({ remaining: 0, winners: [] });
  expect(await receipts(row.id)).toHaveLength(0);
  room.time.millis = opening;
  expect(await room.view(guest, row.id)).toMatchObject({ eligible: true });
  const result = await room.draw(row, request);
  if (result.kind !== "lottery") throw Error("缺少抽奖");
  const user_id = result.data.winners[0]!.user_id;
  const config = { ...lotteryConfig, opens_at: closes_at };
  await room.service.update(owner, room.id, row.id, { version: row.version, config });
  await expect(room.draw(row, request)).rejects.toMatchObject(conflict);
  expect(await room.view(owner, row.id)).toMatchObject({ winners: [{ user_id }] });
  await room.act(admin, row.id, "void", { user_id });
  await expect(room.draw(row)).rejects.toMatchObject(conflict);
});

it.each(["checkin", "tasks"] as const)(
  "已取得的 %s 资格在上游推迟开放后暂时不能用于抽奖",
  async (kind) => {
    const room = gathering(db);
    const source = kind === "checkin" ? await room.checkin() : await room.add("tasks", taskConfig);
    if (kind === "checkin") await room.mark(admin, source.id, guest);
    else await room.complete(source);
    const link = kind === "checkin" ? "attendees" : "completions";
    const row = await room.add("lottery", lotteryConfig, { [link]: source.id });
    expect(await room.view(guest, row.id)).toMatchObject({ eligible: true });
    await room.delay(source);
    expect(await room.view(guest, row.id)).toMatchObject({ eligible: false });
    await expect(room.draw(row)).rejects.toMatchObject(conflict);
    room.time.millis = opening;
    expect(await room.view(guest, row.id)).toMatchObject({ eligible: true });
    await room.draw(row);
  },
);

it("作品改期暂时锁住本人交件与关联的评分投票，仍能查作品和处理他人内容", async () => {
  const room = await exhibition(db);
  const submit = (who: string) => room.act(who, room.board.id, "submit", project);
  const other = await submit(peer);
  if (other.kind !== "board") throw Error("缺少项目");
  const extra = other.data.entries.find((entry) => entry.mine)!.id;
  await room.service.update(owner, room.id, room.board.id, {
    version: room.board.version,
    config: { opens_at, closes_at },
  });
  room.time.millis = opening - 1;
  for (const user of [admin, owner, guest])
    await expect(submit(user)).rejects.toMatchObject(conflict);
  await expect(
    room.act(guest, room.board.id, "remove", { entry_id: room.entry_id }),
  ).rejects.toMatchObject(conflict);
  await expect(room.vote(true)).rejects.toMatchObject(conflict);
  await expect(room.score()).rejects.toMatchObject(conflict);
  await room.act(admin, room.board.id, "remove", { entry_id: extra });
  expect(await room.view(guest, room.board.id)).toMatchObject({ entries: [{ id: room.entry_id }] });
  room.time.millis = opening;
  await submit(guest);
  await room.vote(true);
  await room.score();
  room.time.millis = Date.parse(closes_at);
  await expect(submit(guest)).rejects.toMatchObject(conflict);
});

it("推迟交件后不能新增或确认旧附件，旧文件不被本人撤回；到点后恢复", async () => {
  const room = await projectFixture(db);
  const entry = (await room.submit()).entries[0]!;
  const old = await room.start(entry.id);
  const config = { ...room.board.config, opens_at: new Date(base + 1000).toISOString() };
  await room.service.update(host, room.event.id, room.board.id, {
    version: room.board.version,
    config,
  });
  room.setTime(base + 999);
  await expect(room.start(entry.id)).rejects.toMatchObject(conflict);
  await expect(room.complete(old.id)).rejects.toMatchObject(conflict);
  expect(room.files.complete).not.toHaveBeenCalled();
  expect(room.files.cancel).toHaveBeenCalled();
  expect((await room.list(artist)).files[0]).toMatchObject({ removable: false });
  await expect(
    room.service.fileRemove(artist, room.event.id, room.board.id, old.id),
  ).rejects.toMatchObject({ code: "forbidden" });
  room.setTime(base + 1000);
  const open = await room.start(entry.id);
  await room.complete(open.id);
  expect(room.files.complete).toHaveBeenCalledTimes(1);
});

it.each(["checkin", "tasks"] as const)(
  "%s 推迟开放只准纠错，空记录不留回执，纠错可重试",
  async (kind) => {
    const room = gathering(db);
    const row = kind === "checkin" ? await room.checkin() : await room.add("tasks", taskConfig);
    if (kind === "checkin") await room.mark(admin, row.id, guest);
    else await room.markTask(row);
    const request = randomUUID();
    const clear = (user_id: string, id?: string) =>
      room.act(
        admin,
        row.id,
        "mark",
        kind === "checkin"
          ? { user_id, present: false }
          : { user_id, task_id: bridgeTasks.manual.id, done: false },
        id,
      );
    await room.delay(row);
    await expect(clear(peer)).rejects.toMatchObject(conflict);
    await clear(guest, request);
    await clear(guest, request);
    await expect(clear(peer, request)).rejects.toMatchObject(conflict);
    await expect(clear(guest)).rejects.toMatchObject(conflict);
    expect(await receipts(row.id)).toHaveLength(2);
  },
);

it("同一请求号不能把管理员本人的扫码回执冒充改期后的人工纠错", async () => {
  const room = gathering(db);
  const row = await room.checkin();
  const request = randomUUID();
  const { token } = await room.code(staff, row.id);
  await room.scan(admin, row.id, token, request);
  await room.delay(row);
  await expect(
    room.act(admin, row.id, "mark", { user_id: admin, present: false }, request),
  ).rejects.toMatchObject(conflict);
  expect(await room.view(admin, row.id)).toMatchObject({ source: "scan" });
  expect(await receipts(row.id)).toHaveLength(1);
});

it("开放时刻不变仅调整时区，不让正在扫描的签到码失效", async () => {
  const room = gathering(db);
  const row = await room.add("checkin", { item_id: null, opens_at });
  room.time.millis = opening;
  const { token } = await room.code(staff, row.id);
  const config = { item_id: null, opens_at: new Date(opening).toISOString() };
  await room.service.update(owner, room.id, row.id, { version: row.version, config });
  await room.scan(guest, row.id, token);
});

it("即使已切到现场时段，开放时间与活动结束重合也不能继续参加或开奖", async () => {
  const room = gathering(db);
  const tasks = await room.add("tasks", { ...taskConfig, opens_at });
  const lottery = await room.add("lottery", { ...lotteryConfig, opens_at });
  const checkin = await room.add("checkin", { item_id: null, opens_at });
  Object.assign(room.gate, { current_phase: "session", ends_at: opens_at });
  room.time.millis = opening;
  await expect(room.complete(tasks)).rejects.toMatchObject(conflict);
  await expect(room.draw(lottery)).rejects.toMatchObject(conflict);
  await expect(room.code(admin, checkin.id)).rejects.toMatchObject(conflict);
});
