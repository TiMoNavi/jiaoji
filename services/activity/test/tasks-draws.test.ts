import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, afterAll, expect, it } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { activityActions, activities } from "../src/db";
import { assistantData } from "../src/assistant-data";
import { activityGames, activityPerson } from "@jiaoji/schema";
import { eraseActivityData } from "../src/service";
import {
  bridgeTasks,
  deadline,
  paperBridge,
  prizes,
  results,
  tasks,
} from "./fixtures/paper-bridge";

const self = bridgeTasks.self.id;
const booth = bridgeTasks.code.id;
const manual = bridgeTasks.manual.id;
let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

it("自行、口令、人工三种任务分别确认，重复提交不多计，其他参加者看不到进度", async () => {
  const { host, designer, builder, staff, taskView, complete, mark, now } = await paperBridge(db);
  const code = (await taskView(host)).codes![booth]!;
  expect(Boolean(code)).toBe(true);
  expect((await taskView(builder)).codes).toBeUndefined();
  await expect(complete(designer, booth, "000000")).rejects.toMatchObject({
    code: "validation_failed",
  });
  await expect(complete(designer, manual)).rejects.toMatchObject({ code: "forbidden" });
  await expect(mark(builder, designer, manual)).rejects.toMatchObject({ code: "forbidden" });
  await complete(designer, self);
  await complete(designer, booth, code.toLowerCase());
  const first = await taskView(designer);
  expect(first.done).toEqual({ [self]: now.toISOString(), [booth]: now.toISOString() });
  now.setMilliseconds(500);
  await complete(designer, self);
  await mark(staff, designer, manual);
  await mark(staff, designer, manual);
  expect((await taskView(designer)).done).toEqual({ ...first.done, [manual]: now.toISOString() });
  expect((await taskView(host)).progress).toMatchObject([
    { user_id: designer, done: [self, booth, manual] },
  ]);
  expect(await taskView(builder)).toEqual({ done: {} });
  await mark(staff, designer, manual, false);
  expect((await taskView(designer)).done).toEqual(first.done);
});

it("动作回执仅保留清理所需编号，口令、扫码凭据和其他用户输入不落库", async () => {
  const { host, designer, builder, taskView, service, eventId, act, arrival, board, mark } =
    await paperBridge(db);
  const code = (await taskView(host)).codes![booth]!;
  const request = randomUUID();
  await act(designer, board, "complete", { task_id: booth, code }, request);
  await act(designer, board, "complete", { task_id: booth, code }, request);
  await mark(host, designer, manual);
  const { token } = (await service.query(host, eventId, arrival, "code")) as { token: string };
  await act(builder, arrival, "scan", { token });
  const team = await service.create(host, eventId, { kind: "team" });
  await act(builder, team.id, "create", { name: "桥面组", recruiting: "找试走者" });
  const rows = await db
    .select({ id: activityActions.activityId, input: activityActions.input })
    .from(activityActions);
  const own = rows.filter((row) => [arrival, board, team.id].includes(row.id));
  expect(own).toHaveLength(4);
  expect(own.every((row) => Object.keys(row.input).every((key) => key === "user_id"))).toBe(true);
  expect(own.some((row) => row.input.user_id === designer)).toBe(true);
  await eraseActivityData(db, designer);
  const after = await db
    .select({ id: activityActions.id })
    .from(activityActions)
    .where(eq(activityActions.activityId, board));
  expect(after).toHaveLength(0);
});

it("兼任工作人员或管理员也不能替自己确认，不能给未入场或已退场者补记", async () => {
  const { staff, host, admin, designer, admissions, mark } = await paperBridge(db);
  for (const actor of [staff, admin]) {
    await expect(mark(actor, actor, manual)).rejects.toMatchObject({ code: "forbidden" });
  }
  await mark(host, designer, manual);
  admissions.delete(designer);
  await expect(mark(host, designer, manual)).rejects.toMatchObject({ code: "not_found" });
  await expect(mark(host, randomUUID(), manual)).rejects.toMatchObject({ code: "not_found" });
});

it("到截止时停止自行打卡和工作人员确认，管理者仍可补录，关闭后不再显示口令", async () => {
  const { host, staff, admin, designer, now, board, taskView, complete, mark, configure } =
    await paperBridge(db);
  now.setTime(Date.parse(deadline));
  await expect(complete(designer, self)).rejects.toMatchObject({ code: "conflict" });
  await expect(mark(staff, designer, manual)).rejects.toMatchObject({ code: "conflict" });
  await mark(host, designer, manual);
  expect((await taskView(designer)).done[manual]).toBe(deadline);
  await configure(board, { open: false, config: { ...tasks, closes_at: null } });
  await expect(complete(admin, self)).rejects.toMatchObject({ code: "conflict" });
  await expect(mark(staff, designer, self)).rejects.toMatchObject({ code: "conflict" });
  expect((await taskView(host)).codes?.[booth]).toBeUndefined();
});

it("删除任务或改为人工确认后，不再沿用原来的自行打卡记录", async () => {
  const {
    host,
    designer,
    complete,
    mark,
    checkIn,
    pool,
    taskView,
    configure,
    board,
    service,
    eventId,
  } = await paperBridge(db, 1);
  await checkIn(designer);
  await complete(designer, self);
  expect((await pool(designer)).eligible).toBe(true);
  const changed = { ...bridgeTasks.self, verify: "organizer" };
  await configure(board, { config: { ...tasks, tasks: [changed] } });
  expect((await taskView(designer)).done).toEqual({});
  expect((await pool(designer)).eligible).toBe(false);
  await mark(host, designer, self);
  expect((await pool(designer)).eligible).toBe(true);
  await configure(board, { config: { ...tasks, tasks: [] } });
  expect((await taskView(host)).done).toEqual({});
  expect((await taskView(host)).progress).toEqual([]);
  expect((await service.list(designer, eventId)).items.map((item) => item.kind)).toEqual([
    "checkin",
  ]);
});

it("退出或移出本场后不在奖池，重新入场必须重新完成任务", async () => {
  const {
    host,
    designer,
    admissions,
    complete,
    taskView,
    service,
    eventId,
    draw,
    lottery,
    board,
    configure,
    pool,
  } = await paperBridge(db, 1);
  await configure(lottery, { links: { completions: board } });
  await complete(designer, self);
  expect((await pool(designer)).eligible).toBe(true);
  admissions.delete(designer);
  expect((await pool(host)).remaining).toBe(0);
  await expect(draw()).rejects.toMatchObject({ code: "conflict" });
  admissions.set(designer, randomUUID());
  expect((await pool(designer)).eligible).toBe(false);
  expect((await taskView(designer)).done).toEqual({});
  expect((await taskView(host)).progress).toEqual([]);
  const report = await service.report(host, eventId);
  expect(JSON.stringify(report).includes(designer)).toBe(false);
  await complete(designer, self);
  expect((await pool(designer)).eligible).toBe(true);
});

it("资格只看接入的签到与任务，缺哪项就说明哪项，两边分别达标不能抽", async () => {
  const { host, designer, builder, staff, complete, checkIn, mark, pool, draw } =
    await paperBridge(db);
  const start = await pool(designer);
  expect(start.eligibility_reasons.join(" ")).toMatch(/签到.*2.*打卡/);
  expect(start.remaining).toBeUndefined();
  await checkIn(designer);
  await complete(designer, self);
  await complete(builder, self);
  await mark(staff, builder, manual);
  expect((await pool(designer)).eligibility_reasons).toEqual([expect.stringMatching(/1.*打卡/)]);
  expect((await pool(builder)).eligibility_reasons).toEqual([expect.stringContaining("签到")]);
  expect((await pool(host)).empty_reason).toMatch(/签到.*2.*打卡/);
  await expect(draw()).rejects.toThrow(/签到.*2.*打卡/);
  await mark(staff, designer, manual);
  expect(await pool(designer)).toMatchObject({ eligible: true, eligibility_reasons: [] });
  await expect(draw(0, staff)).rejects.toMatchObject({ code: "forbidden" });
  const drawn = results(await draw());
  expect(drawn.winners.map((row) => row.user_id)).toEqual([designer]);
  expect(drawn.empty_reason).toMatch(/中奖/);
  expect((await pool(designer)).eligibility_reasons.join(" ")).toMatch(/中奖/);
});

it("不接限制时所有在场成员可参加。单独接一个来源只启用对应条件", async () => {
  const {
    host,
    admin,
    designer,
    builder,
    lottery,
    arrival,
    board,
    configure,
    pool,
    checkIn,
    complete,
  } = await paperBridge(db, 1);
  await configure(lottery, { links: {} });
  expect((await pool(host)).eligible).toBe(false);
  expect((await pool(admin)).eligible).toBe(true);
  expect((await pool(designer)).eligible).toBe(true);
  await checkIn(designer);
  await complete(builder, self);
  await configure(lottery, { links: { attendees: arrival } });
  expect((await pool(designer)).eligible).toBe(true);
  expect((await pool(builder)).eligible).toBe(false);
  await configure(lottery, { links: { completions: board } });
  expect((await pool(designer)).eligible).toBe(false);
  expect((await pool(builder)).eligible).toBe(true);
});

it("签到和打卡结束后仍使用有效记录，关闭抽奖后管理者也不能开出新奖项", async () => {
  const { host, designer, checkIn, complete, configure, arrival, board, lottery, draw, pool } =
    await paperBridge(db, 1);
  await checkIn(designer);
  await complete(designer, self);
  await configure(arrival, { open: false });
  await configure(board, { open: false });
  expect((await pool(designer)).eligible).toBe(true);
  await configure(lottery, { open: false });
  expect((await pool(designer)).eligible).toBe(false);
  await expect(draw(0, host)).rejects.toMatchObject({ code: "conflict" });
});

it("重复开奖与不同奖项并发都只允许同一人中奖一次", async () => {
  const { host, admin, designer, checkIn, complete, pool, draw } = await paperBridge(db, 1);
  await checkIn(designer);
  await complete(designer, self);
  const request = randomUUID();
  const attempts = await Promise.allSettled([draw(0, host, request), draw(1, admin)]);
  expect(attempts.filter((entry) => entry.status === "fulfilled")).toHaveLength(1);
  const won = await pool(host);
  expect(won.winners).toHaveLength(1);
  const index = prizes.findIndex((prize) => prize.id === won.winners[0]!.prize_id);
  expect(results(await draw(index, host, request)).winners).toHaveLength(1);
  expect((await pool(designer)).eligible).toBe(false);
});

it("作废产生空位，重放旧请求不会意外补抽，原获奖人不再参与", async () => {
  const { host, designer, builder, checkIn, complete, draw, revoke, pool } = await paperBridge(
    db,
    1,
  );
  await checkIn(designer);
  await complete(designer, self);
  const original = randomUUID();
  await draw(0, host, original);
  await revoke(designer);
  await revoke(designer);
  expect(await pool(designer)).toMatchObject({ eligible: false, winners: [] });
  expect((await pool(designer)).eligibility_reasons.join(" ")).toMatch(/作废/);
  await expect(draw()).rejects.toThrow(/作废/);
  await checkIn(builder);
  await complete(builder, self);
  expect(results(await draw(0, host, original)).winners).toHaveLength(0);
  expect(results(await draw()).winners.map((row) => row.user_id)).toEqual([builder]);
  expect((await pool(host)).remaining).toBe(0);
});

it("已离场获奖者不在公开名单显示，管理者确认作废前不自动补抽", async () => {
  const { host, designer, builder, admissions, checkIn, complete, draw, revoke, pool } =
    await paperBridge(db, 1);
  await checkIn(designer);
  await complete(designer, self);
  await draw();
  admissions.delete(designer);
  await checkIn(builder);
  await complete(builder, self);
  expect((await pool(builder)).winners).toEqual([]);
  expect((await pool(host)).winners[0]).toMatchObject({ user_id: designer, name: "已离场" });
  expect(results(await draw()).winners.map((row) => row.user_id)).toEqual([designer]);
  await revoke(designer);
  expect(results(await draw()).winners.map((row) => row.user_id)).toEqual([builder]);
});

it("旧场只有完成时间时仍能显示，账号注销后删除打卡和奖单痕迹", async () => {
  const { board, designer, taskView, checkIn, draw, pool, complete } = await paperBridge(db, 1);
  const [row] = await db
    .select({ state: activities.state })
    .from(activities)
    .where(eq(activities.id, board));
  const at = "2031-05-05T07:15:00Z";
  await db
    .update(activities)
    .set({ state: { ...(row!.state as object), done: { [designer]: { [self]: at } } } })
    .where(eq(activities.id, board));
  expect((await taskView(designer)).done[self]).toEqual(at);
  await checkIn(designer);
  await expect(draw()).rejects.toMatchObject({ code: "conflict" });
  await complete(designer, self);
  expect(results(await draw()).winners).toHaveLength(1);
  await eraseActivityData(db, designer);
  expect((await pool(designer)).winners).toEqual([]);
  expect((await taskView(designer)).done).toEqual({});
});

it("默认无奖项，设置后还没有人进场也说明原因", async () => {
  const { host, designer, service, eventId, admissions, lottery, pool, configure, draw } =
    await paperBridge(db);
  const draft = await service.create(host, eventId, { kind: "lottery" });
  if (draft.kind !== "lottery") throw new Error("虚构场次缺少抽奖");
  expect(draft.config).toEqual({ prizes: [], min_tasks: 1 });
  expect(draft.data).toMatchObject({ eligible: false, remaining: 0, winners: [] });
  await configure(lottery, { config: draft.config, links: {} });
  expect(
    (await service.list(designer, eventId)).items.some((item) => item.kind === "lottery"),
  ).toBe(false);
  for (const user of admissions.keys()) if (user !== host) admissions.delete(user);
  await configure(lottery, { config: { prizes, min_tasks: 1 } });
  expect((await pool(host)).empty_reason).toMatch(/入场/);
  await expect(draw()).rejects.toThrow(/入场/);
});

it("参与人数少于名额时只抽够资格者，人员补齐后只填剩余名额", async () => {
  const {
    host,
    designer,
    builder,
    staff,
    checkIn,
    complete,
    mark,
    draw,
    pool,
    configure,
    lottery,
  } = await paperBridge(db, 1);
  const onePrize = { ...prizes[0]!, count: 2 };
  await configure(lottery, { config: { prizes: [onePrize], min_tasks: 1 } });
  for (const user of [designer, builder, staff]) await checkIn(user);
  await complete(designer, self);
  await mark(host, builder, manual);
  await mark(host, builder, manual, false);
  const first = results(await draw());
  expect(first.winners.map((winner) => winner.user_id)).toEqual([designer]);
  expect(first.empty_reason).toMatch(/中奖/);
  await mark(host, builder, manual);
  expect(results(await draw()).winners.map((winner) => winner.user_id)).toEqual([
    designer,
    builder,
  ]);
  await complete(staff, self);
  expect((await pool(staff)).eligibility_reasons.join(" ")).toMatch(/抽完/);
  expect(await pool(host)).toMatchObject({ remaining: 0 });
  expect((await pool(host)).empty_reason).toBeUndefined();
  await expect(configure(lottery, { config: { prizes, min_tasks: 1 } })).rejects.toMatchObject({
    code: "conflict",
  });
});

it("缺少当次入场编号时不新增打卡或奖单，恢复后再参与", async () => {
  const { host, designer, admissions, board, lottery, configure, pool, complete, mark, draw } =
    await paperBridge(db, 1);
  for (const id of admissions.keys()) if (id !== host && id !== designer) admissions.delete(id);
  admissions.set(designer, undefined);
  await expect(complete(designer, self)).rejects.toMatchObject({ code: "conflict" });
  await expect(mark(host, designer, manual)).rejects.toMatchObject({ code: "conflict" });
  await configure(lottery, { links: {} });
  expect((await pool(designer)).eligibility_reasons.join(" ")).toMatch(/入场/);
  await expect(draw()).rejects.toThrow(/入场/);
  admissions.set(designer, randomUUID());
  await configure(lottery, { links: { completions: board } });
  await complete(designer, self);
  const result = results(await draw());
  expect(result.winners).toHaveLength(1);
  expect(Object.keys(result.winners[0]!).sort()).toEqual(["name", "prize_id", "user_id"]);
});

it("管理者问助手查人或查奖，均不能把离场或重新入场的本人连回原奖单", async () => {
  const room = await paperBridge(db, 1);
  const { checkIn, complete, draw, host, designer, admissions, eventId, service, now } = room;
  await checkIn(designer);
  await complete(designer, self);
  await draw();
  async function assistant() {
    const { items } = await service.list(host, eventId, "assistant");
    const person = assistantData(items, activityPerson.name, now, designer);
    const games = assistantData(items, activityGames.name, now);
    return { prizes: person.get("prizes"), lists: games.get("lotteries") };
  }
  expect((await assistant()).prizes).toHaveLength(1);
  admissions.delete(designer);
  expect((await assistant()).prizes).toEqual([]);
  admissions.set(designer, randomUUID());
  const after = await assistant();
  expect(after.prizes).toEqual([]);
  expect(after.lists).toMatchObject([{ prizes: prizes.map(() => ({ winners: [] })) }]);
  expect((await room.pool(host)).winners[0]).toMatchObject({ user_id: designer, name: "已离场" });
});
