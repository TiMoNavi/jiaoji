import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ACTIVITY_INTERNAL } from "@jiaoji/schema";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { createActivityReader } from "../src/read";
import { admin, conference, endsAt, guest, owner, peer, staff } from "./fixtures/conference";
import { eq } from "drizzle-orm";
import { activities } from "../src/db";
import { createAttendance } from "../src/attendance";
import { createActivityCards } from "../src/cards";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let scene: ReturnType<typeof conference>;

beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
}, 60_000);
beforeEach(() => {
  scene = conference(db);
});
afterAll(async () => storage?.pg.close());

const close = (row: { id: string; version: number }) =>
  scene.service.update(admin, scene.id, row.id, { open: false, version: row.version });

async function attendance() {
  const { attendance } = createAttendance(db, scene.signups, { gates: async () => scene.gates });
  return ACTIVITY_INTERNAL.attendance.output.parse(await attendance({ event_id: scene.id }));
}

it("没有签到、已开启无人签到、模板未实际使用三种状态各自取对分母", async () => {
  expect(await attendance()).toEqual({ enabled: false, user_ids: [] });
  const row = await scene.checkin();
  expect(await attendance()).toEqual({ enabled: true, user_ids: [] });
  await close(row);
  expect(await attendance()).toEqual({ enabled: false, user_ids: [] });
  const other = conference(db);
  await other.mark(admin, (await other.checkin()).id, guest);
  expect(await attendance()).toEqual({ enabled: false, user_ids: [] });
});

it("多处签到按人去重，兼任管理的参与者照算，创建者不算，移出或换入场轮次后不再计", async () => {
  const first = await scene.checkin();
  const second = await scene.checkin();
  await scene.scan(guest, first.id, (await scene.code(staff, first.id)).token);
  await scene.mark(staff, second.id, guest);
  await scene.mark(owner, first.id, admin);
  await scene.mark(admin, second.id, staff);
  const result = await attendance();
  expect(result.enabled).toBe(true);
  expect(result.user_ids.sort()).toEqual([admin, staff, guest].sort());
  scene.members.delete(guest);
  scene.admissions.set(admin, randomUUID());
  scene.admissions.delete(staff);
  expect(await attendance()).toEqual({ enabled: true, user_ids: [] });
  scene.members.add(guest);
  scene.admissions.set(guest, randomUUID());
  expect(await attendance()).toEqual({ enabled: true, user_ids: [] });
  await scene.mark(owner, second.id, guest);
  expect(await attendance()).toEqual({ enabled: true, user_ids: [guest] });
});

it("关闭后和刚结束时管理员仍能补录及撤销，历史不再给推荐池，撤到零也不退回已报名人数", async () => {
  const row = await scene.checkin();
  await close(row);
  scene.time.millis = endsAt;
  await expect(scene.mark(staff, row.id, peer)).rejects.toMatchObject({ code: "conflict" });
  await scene.mark(admin, row.id, peer);
  expect(await attendance()).toEqual({ enabled: true, user_ids: [peer] });
  const reader = createActivityReader(db, scene.signups);
  expect(await reader.pool(scene.id, "checked_in")).toBeNull();
  await scene.mark(owner, row.id, peer, false);
  expect(await attendance()).toEqual({ enabled: true, user_ids: [] });
});

it("无入场轮次的旧记录可查原始补签，不能算作当前参加者已签到，也不能挂到新班级", async () => {
  const row = await scene.checkin();
  const at = new Date(endsAt - 2000).toISOString();
  await db
    .update(activities)
    .set({
      state: {
        secret: randomUUID(),
        present: {
          [guest]: { at, by: "organizer" },
          [owner]: { at, by: "scan", admissionId: scene.admissions.get(owner) },
          [peer]: { at, by: "scan", admissionId: scene.admissions.get(peer) },
        },
      },
    })
    .where(eq(activities.id, row.id));
  expect(await attendance()).toEqual({ enabled: true, user_ids: [peer] });
  const reader = createActivityReader(db, scene.signups);
  expect(await reader.pool(scene.id, "checked_in")).toEqual([peer]);
  const result = await scene.service.report(owner, scene.id);
  const parsed = ACTIVITY_INTERNAL.report.output.parse(result);
  const table = parsed.tables[0]!;
  const old = table.rows.findIndex(([name]) => name === "陆禾");
  expect(table.rows[old]).toEqual(["陆禾", at, "补签", "历史签到，入场待核实"]);
  expect(table.admission_ids![old]).toBeNull();
  expect(parsed.sections[0]!.metrics).toContainEqual({ label: "已签到", value: "1 / 4" });
});

it("取消后复盘可以核对历史签到，现场签到和推荐池仍关闭", async () => {
  const row = await scene.checkin();
  await scene.mark(owner, row.id, peer);
  scene.gate.status = "cancelled";
  expect(await attendance()).toEqual({ enabled: true, user_ids: [peer] });
  const reader = createActivityReader(db, scene.signups, undefined, {
    gates: async () => scene.gates,
  });
  await expect(reader.pool(scene.id, "checked_in")).rejects.toMatchObject({ code: "not_found" });
  await expect(scene.mark(owner, row.id, guest)).rejects.toThrow();
  expect(await attendance()).toEqual({ enabled: true, user_ids: [peer] });
});

it("活动已下架、跨场闸门或报名服务故障时拒绝提供集合，不伪装成未开签到", async () => {
  const row = await scene.checkin();
  await scene.mark(owner, row.id, peer);
  scene.gate.status = "draft";
  await expect(attendance()).rejects.toMatchObject({ code: "not_found" });
  scene.gate.status = "published";
  scene.gates.events = [conference(db).gate];
  await expect(attendance()).rejects.toMatchObject({ code: "not_found" });
  scene.gates.events = [scene.gate];
  scene.signups.roster = async () => {
    throw Error("报名服务不可用");
  };
  await expect(attendance()).rejects.toThrow();
});

it("等待报名资格核验时撤销的签到不计数，不把本地事务留在跨服务请求中", async () => {
  const row = await scene.checkin();
  await scene.mark(staff, row.id, guest);
  const reader = createAttendance(
    db,
    {
      async roster(input) {
        const current = await scene.signups.roster(input);
        await scene.mark(owner, row.id, guest, false);
        return current;
      },
    },
    { gates: async () => scene.gates },
  );
  expect(await reader.attendance({ event_id: scene.id })).toEqual({ enabled: true, user_ids: [] });
});

async function previousAttendance() {
  const before = "2036-10-01T07:00:00Z";
  const task = { id: randomUUID(), title: "集章", description: "", verify: "self" };
  const arrival = await scene.checkin();
  const tasks = await scene.service.create(admin, scene.id, {
    kind: "tasks",
    config: { tasks: [task], closes_at: null },
  });
  await db
    .update(activities)
    .set({ state: { secret: randomUUID(), present: { [guest]: { at: before, by: "scan" } } } })
    .where(eq(activities.id, arrival.id));
  await db
    .update(activities)
    .set({ state: { secret: randomUUID(), done: { [guest]: { [task.id]: before } } } })
    .where(eq(activities.id, tasks.id));
  const reader = createActivityCards(
    db,
    scene.signups,
    { gates: async () => scene.gates },
    () => new Date(scene.time.millis),
  );
  return { before, task, arrival, tasks, reader };
}

it("没有对应入场轮次的历史时间不占用首页进度和新打卡，重新确认后才进入本轮", async () => {
  const { before, task, arrival, tasks, reader } = await previousAttendance();
  const input = { event_id: scene.id, user_id: guest };
  expect((await reader.home(input)).modules).toMatchObject([
    { kind: "checkin", checked_in: false, actions: ["scan"] },
    { kind: "tasks", done: 0 },
  ]);
  const { targets: published } = await reader.publicationTargets(input);
  expect((await reader.cards({ ...input, published })).items).toMatchObject([
    { kind: "task", actions: ["complete"] },
  ]);
  await scene.mark(staff, arrival.id, guest);
  await scene.act(guest, tasks.id, "complete", { task_id: task.id });
  expect((await reader.home(input)).modules).toMatchObject([
    { kind: "checkin", checked_in: true },
    { kind: "tasks", done: 1 },
  ]);
  expect((await reader.cards({ ...input, published })).items).toEqual([]);
  expect(await attendance()).toEqual({ enabled: true, user_ids: [guest] });
  for (const board of [arrival, tasks]) {
    const [stored] = await db
      .select({ state: activities.state })
      .from(activities)
      .where(eq(activities.id, board.id));
    expect(JSON.stringify(stored?.state)).toContain(before);
  }
});
