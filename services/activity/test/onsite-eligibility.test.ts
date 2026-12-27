import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import type { CheckinCode } from "@jiaoji/schema";
import { activities } from "../src/db";
import { paper } from "./fixtures/conference";
import { bridgeTasks, paperBridge, results, tasks } from "./fixtures/paper-bridge";

const self = bridgeTasks.self.id;
const manual = bridgeTasks.manual.id;
const conflict = { code: "conflict" };
const priorTime = "2031-05-05T07:15:00Z";
const session_label = "乙场 · 纸桥工作坊 · 西厅";
const identified = { session_label, checkin_ref: expect.any(String) };
type Scene = Awaited<ReturnType<typeof paperBridge>>;
let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

async function workshop() {
  const scene = await paperBridge(db, 1);
  const { host, service, arrival, eventId, configure } = scene;
  const item = { ...paper, starts_at: "2031-05-05T07:00:00Z", ends_at: "2031-05-05T09:00:00Z" };
  const schedule = await service.create(host, eventId, {
    kind: "schedule",
    config: { items: [item] },
  });
  await configure(arrival, { links: { sessions: schedule.id }, config: { item_id: item.id } });
  return scene;
}

async function scan({ host, designer, service, eventId, arrival, act }: Scene, request?: string) {
  const { token } = (await service.query(host, eventId, arrival, "code")) as CheckinCode;
  return act(designer, arrival, "scan", { token }, request);
}

async function attendance({ designer, service, eventId, arrival }: Scene) {
  const { items } = await service.list(designer, eventId);
  return items.find((item) => item.id === arrival)!.data;
}

it.each(["先签到", "先打卡"])("退出后再入场，%s也不能把上次的记录拼成开奖资格", async (order) => {
  const scene = await workshop();
  const { designer, host, admissions, taskView, act, board, pool, draw } = scene;
  const arrivalRequest = randomUUID();
  const taskRequest = randomUUID();
  const complete = (request?: string) =>
    act(designer, board, "complete", { task_id: self }, request);
  await scan(scene, arrivalRequest);
  await complete(taskRequest);
  expect((await pool(designer)).eligible).toBe(true);
  admissions.delete(designer);
  expect((await pool(host)).remaining).toBe(0);
  await expect(draw()).rejects.toMatchObject(conflict);
  admissions.set(designer, randomUUID());
  await scan(scene, arrivalRequest);
  await complete(taskRequest);
  expect(await attendance(scene)).toEqual({ ...identified, checked_in_at: null, source: null });
  expect((await taskView(designer)).done).toEqual({});
  expect((await pool(designer)).eligibility_reasons).toHaveLength(2);
  const firstScan = order === "先签到";
  if (firstScan) await scan(scene);
  else await complete();
  const missing = firstScan ? /打卡/ : /签到/;
  expect((await pool(designer)).eligibility_reasons).toEqual([expect.stringMatching(missing)]);
  await expect(draw()).rejects.toMatchObject(conflict);
  if (firstScan) await complete();
  else await scan(scene);
  expect((await pool(designer)).eligible).toBe(true);
  expect(results(await draw()).winners.map((row) => row.user_id)).toEqual([designer]);
});

async function addLegacyRecords({ designer, arrival, board }: Scene) {
  const present = { [designer]: { at: priorTime, by: "organizer" } };
  const done = { [designer]: { [self]: priorTime } };
  await db
    .update(activities)
    .set({ state: { secret: randomUUID(), present } })
    .where(eq(activities.id, arrival));
  await db
    .update(activities)
    .set({ state: { secret: randomUUID(), done } })
    .where(eq(activities.id, board));
}

it("无轮次的原签到及打卡只作历史展示，本人再次操作才得到本轮开奖资格", async () => {
  const scene = await workshop();
  const { designer, admissions, taskView, complete, pool, draw, now } = scene;
  const admission = admissions.get(designer);
  await addLegacyRecords(scene);
  admissions.set(designer, undefined);
  expect(await attendance(scene)).toEqual({
    session_label,
    historical: true,
    checked_in_at: priorTime,
    source: "manual",
  });
  expect((await taskView(designer)).done).toEqual({ [self]: priorTime });
  expect((await pool(designer)).eligibility_reasons.join(" ")).toMatch(/入场/);
  await expect(draw()).rejects.toMatchObject(conflict);
  admissions.set(designer, admission);
  expect((await pool(designer)).eligibility_reasons).toHaveLength(2);
  await expect(draw()).rejects.toMatchObject(conflict);
  await scan(scene);
  expect(await attendance(scene)).toEqual({
    ...identified,
    checked_in_at: now.toISOString(),
    source: "scan",
  });
  expect((await pool(designer)).eligibility_reasons.join(" ")).toMatch(/打卡/);
  await complete(designer, self);
  expect((await taskView(designer)).done).toEqual({ [self]: now.toISOString() });
  expect((await pool(designer)).eligible).toBe(true);
  expect(results(await draw()).winners.map((row) => row.user_id)).toEqual([designer]);
});

it("旧打卡不能免掉本次现场口令，补签和人工确认只对当次入场生效", async () => {
  const scene = await workshop();
  const { host, designer, board, admissions, checkIn, complete, mark, taskView, pool, now } = scene;
  await addLegacyRecords(scene);
  const code = bridgeTasks.code.id;
  await db
    .update(activities)
    .set({
      state: {
        secret: randomUUID(),
        done: {
          [designer]: { [code]: priorTime, [manual]: { at: priorTime, verify: "organizer" } },
        },
      },
    })
    .where(eq(activities.id, board));
  await checkIn(designer);
  expect(await attendance(scene)).toEqual({
    ...identified,
    checked_in_at: now.toISOString(),
    source: "owner",
  });
  expect((await taskView(designer)).done).toEqual({ [manual]: priorTime, [code]: priorTime });
  await expect(complete(designer, code)).rejects.toMatchObject({ code: "validation_failed" });
  await expect(complete(designer, manual)).rejects.toMatchObject({ code: "forbidden" });
  expect((await pool(designer)).eligible).toBe(false);
  await mark(host, designer, manual);
  expect((await taskView(designer)).done[manual]).toEqual(now.toISOString());
  expect((await pool(designer)).eligible).toBe(true);
  admissions.set(designer, randomUUID());
  expect((await pool(designer)).eligibility_reasons).toHaveLength(2);
  await checkIn(designer);
  const codes = (await taskView(host)).codes!;
  await complete(designer, code, codes[code]);
  expect((await pool(designer)).eligible).toBe(true);
});

it("变更任务验证方式后，旧的自行打卡不能充当人工确认，原时间保留", async () => {
  const scene = await workshop();
  const { host, designer, board, configure, taskView, mark, pool, draw } = scene;
  await addLegacyRecords(scene);
  await scan(scene);
  expect((await pool(designer)).eligible).toBe(false);
  const replacement = { ...bridgeTasks.self, verify: "organizer" };
  await configure(board, { config: { ...tasks, tasks: [replacement] } });
  expect((await taskView(designer)).done).toEqual({});
  expect((await pool(designer)).eligible).toBe(false);
  await expect(draw()).rejects.toMatchObject(conflict);
  const [row] = await db
    .select({ state: activities.state })
    .from(activities)
    .where(eq(activities.id, board));
  expect(row!.state).toMatchObject({
    done: { [designer]: { [self]: { at: priorTime, verify: "self" } } },
  });
  await mark(host, designer, self);
  expect(results(await draw()).winners.map((row) => row.user_id)).toEqual([designer]);
});

it("活动结束的那一刻停止新开奖与打卡，管理者仍可按角色补录", async () => {
  const scene = await workshop();
  const {
    now,
    host,
    admin,
    builder,
    staff,
    designer,
    arrival,
    board,
    act,
    configure,
    complete,
    mark,
    pool,
    draw,
  } = scene;
  await configure(board, { config: { ...tasks, closes_at: null } });
  await scan(scene);
  await complete(designer, self);
  expect((await pool(host)).remaining).toBe(1);
  now.setTime(Date.parse("2031-05-05T10:00:00Z"));
  for (const manager of [host, admin])
    await expect(draw(0, manager)).rejects.toMatchObject(conflict);
  await expect(complete(admin, self)).rejects.toMatchObject(conflict);
  await expect(mark(staff, builder, manual)).rejects.toMatchObject(conflict);
  const supplement = (actor: string) =>
    act(actor, arrival, "mark", { user_id: builder, present: true });
  await expect(supplement(staff)).rejects.toMatchObject(conflict);
  expect((await supplement(admin)).data).toMatchObject({
    present: expect.arrayContaining([
      expect.objectContaining({ user_id: builder, source: "admin" }),
    ]),
  });
  await mark(host, builder, manual);
  expect((await scene.taskView(builder)).done[manual]).toBe(now.toISOString());
  expect((await pool(host)).winners).toEqual([]);
});
