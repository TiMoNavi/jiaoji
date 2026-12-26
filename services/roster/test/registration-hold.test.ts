import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ROSTER_INTERNAL, Uuid } from "@jiaoji/schema";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { registrationAnswers, registrationChecks } from "../src/db";
import { copyRegistrationForm } from "../src/forms";
import { createRosterApi, eraseRosterUser, removeEventRoster } from "../src/public";
import { answers, member, owner, submission, text, writing } from "./fixtures/registration-form";
import { change, fixture } from "./fixtures/registration-form-api";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const first = owner.user_id;
const second = member.user_id;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

function activity() {
  const api = createRosterApi(db);
  const form = fixture(db);
  const event_id = form.event.id;
  const begin = (user_ids = [first]) => api.beginRegistration({ event_id, user_ids });
  const finish = (token: string) => api.finishRegistration({ token });
  const history = () =>
    db.select().from(registrationChecks).where(eq(registrationChecks.eventId, event_id));
  const submit = (user = first, body: unknown = submission) =>
    form.request("POST", "/mine/submit", { user, body });
  return { ...form, event_id, begin, finish, submit, history };
}

it("首次加题前也保护一批无题的入场，结束幂等，其他场的改题独立", async () => {
  const { begin, finish, edit, history, event_id } = activity();
  const result = await begin([first, second]);
  expect(ROSTER_INTERNAL.beginRegistration.output.parse(result)).toEqual(result);
  expect(result.eligible).toEqual([first, second]);
  const [record] = await history();
  expect(record).toEqual({ token: result.token, eventId: event_id, until: expect.any(Date) });
  expect((await edit()).status).toBe(409);
  expect((await activity().edit()).status).toBe(200);
  expect(await finish(result.token)).toEqual({});
  expect(await finish(result.token)).toEqual({});
  expect(await history()).toEqual([]);
  expect((await edit()).status).toBe(200);
});

it("多批可重叠，旧令牌、未知令牌和跨场结束都不能释放尚未完成的另一批", async () => {
  const { begin, finish, edit, history } = activity();
  const [one, two] = await Promise.all([begin(), begin([second])]);
  expect(one.token).not.toBe(two.token);
  expect(await history()).toHaveLength(2);
  const other = await activity().begin();
  await Promise.all([
    finish(one.token),
    finish(one.token),
    finish(other.token),
    finish(randomUUID()),
  ]);
  expect(await history()).toMatchObject([{ token: two.token }]);
  expect((await edit()).status).toBe(409);
  await finish(two.token);
  expect((await edit()).status).toBe(200);
});

it("无人合格也返回新令牌，不实际保护。草稿和另一场提交都不算本场答卷", async () => {
  const { begin, finish, edit, history, request } = activity();
  const other = activity();
  await edit();
  await other.edit();
  await other.submit();
  await request("PUT", "/mine/draft", { body: { version: 1, answers } });
  const empty = await begin();
  expect(empty.eligible).toEqual([]);
  expect(Uuid.parse(empty.token)).toBeTruthy();
  expect((await begin()).token).not.toBe(empty.token);
  expect(await history()).toEqual([]);
  await finish(empty.token);
  expect((await edit({ ...change, version: 1 })).status).toBe(200);
});

it("按当前必填，批量和单人同口径。兼容修订沿用旧答案，换题后不能绕过", async () => {
  const { begin, finish, edit, submit, complete } = activity();
  await edit();
  expect((await submit()).status).toBe(200);
  const questions = [text, { ...text, id: "optional", required: false }];
  await edit({ ...change, version: 1, questions });
  expect((await submit(second, { ...submission, version: 2, answers: [writing] })).status).toBe(
    200,
  );
  const check = await begin([second, randomUUID(), first]);
  expect(check.eligible).toEqual([second, first]);
  expect(await complete(first)).toBe(true);
  expect(await complete(second)).toBe(true);
  const next = { ...change, version: 2, questions: [{ ...text, label: "想看哪一座纸桥" }] };
  expect((await edit(next)).status).toBe(409);
  await finish(check.token);
  expect((await edit(next)).status).toBe(200);
  expect((await begin([first, second])).eligible).toEqual([]);
  expect(await complete(second)).toBe(false);
});

it("保护的是题版，同一场的其他用户仍可提交和开启下一批", async () => {
  const { begin, finish, edit, submit, history } = activity();
  await edit();
  await submit(first);
  const previous = await begin([first, second]);
  expect(previous.eligible).toEqual([first]);
  expect((await submit(second)).status).toBe(200);
  const current = await begin([second, first]);
  expect(current.eligible).toEqual([second, first]);
  await finish(previous.token);
  expect(await history()).toMatchObject([{ token: current.token }]);
  await finish(current.token);
  expect(await history()).toEqual([]);
});

it.each([false, true])(
  "只有选填或未启用时不强制答题，也不能在本批入场前改成必填（enabled=%s）",
  async (enabled) => {
    const { begin, finish, edit } = activity();
    await edit({ version: 0, enabled, questions: [{ ...text, required: !enabled }] });
    const check = await begin([second, first]);
    expect(check.eligible).toEqual([second, first]);
    const next = { ...change, version: 1 };
    expect((await edit(next)).status).toBe(409);
    await finish(check.token);
    expect((await edit(next)).status).toBe(200);
    expect((await begin()).eligible).toEqual([]);
  },
);

it("同场首版复制不得改动正在入场的必答条件，已有题版可幂等重试", async () => {
  const source = activity();
  const target = activity();
  await source.edit();
  const checked = await target.begin();
  const copy = () => copyRegistrationForm(db, source.event_id, target.event_id);
  await expect(copy()).rejects.toMatchObject({ code: "conflict" });
  expect(await target.complete()).toBe(true);
  await target.finish(checked.token);
  await copy();
  expect(await target.complete()).toBe(false);
  await target.submit();
  const next = await target.begin();
  await copy();
  expect((await target.edit({ ...change, version: 1 })).status).toBe(409);
  await target.finish(next.token);
});

it("申请与改题并发时只有一份有效结果，不能既放入场又启用新必答", async () => {
  const { begin, edit, finish, history } = activity();
  const [checked, revised] = await Promise.all([begin(), edit()]);
  expect([200, 409]).toContain(revised.status);
  expect(checked.eligible).toEqual(revised.ok ? [] : [first]);
  expect(await history()).toHaveLength(revised.ok ? 0 : 1);
  await finish(checked.token);
});

it("保护从核验完成后持续 60 秒，过期自动恢复，迟到的结束不能碰新批次", async () => {
  const { begin, edit, finish, history } = activity();
  const stale = await begin();
  const [remaining] = await db
    .select({
      seconds: sql<number>`extract(epoch from (${registrationChecks.until} - clock_timestamp()))::float`,
    })
    .from(registrationChecks)
    .where(eq(registrationChecks.token, stale.token));
  expect(remaining!.seconds).toBeGreaterThan(50);
  expect(remaining!.seconds).toBeLessThanOrEqual(60);
  await expire(stale.token);
  const fresh = await begin();
  await finish(stale.token);
  expect(await history()).toMatchObject([{ token: fresh.token }]);
  expect((await edit()).status).toBe(409);
  await expire(fresh.token);
  expect((await edit()).status).toBe(200);
  expect(await history()).toEqual([]);
});

async function expire(token: string) {
  await db
    .update(registrationChecks)
    .set({ until: sql`clock_timestamp() - interval '1 second'` })
    .where(eq(registrationChecks.token, token));
}

it("注销删除本人答案，不在令牌留下用户资料；删活动一并清理保护", async () => {
  const { begin, edit, submit, history, complete, event_id } = activity();
  await edit();
  await submit();
  await begin();
  await eraseRosterUser(db, first);
  expect(await complete()).toBe(false);
  const rows = await history();
  expect(rows).toHaveLength(1);
  expect(JSON.stringify(rows)).not.toContain(first);
  await removeEventRoster(db, event_id);
  expect(await history()).toEqual([]);
});

it("本地调用同样拒绝空批次、超限、重复和大小写伪重复，不留下保护", async () => {
  const { begin, history } = activity();
  const user = "aaaaaaaa-1111-4aaa-8aaa-111111111111";
  for (const ids of [
    [],
    [user, user.toUpperCase()],
    [first, first],
    ["wrong"],
    Array.from({ length: 5001 }, () => randomUUID()),
  ]) {
    await expect(begin(ids)).rejects.toMatchObject({ code: "validation_failed" });
  }
  expect(await history()).toEqual([]);
  expect((await begin([user.toUpperCase()])).eligible).toEqual([user]);
  expect(ROSTER_INTERNAL.beginRegistration.retry).toBe(false);
  expect(ROSTER_INTERNAL.finishRegistration.retry).toBe(false);
});

it("5000 人只做成批查询，不按人反复取表，返回值不含题目、答案和其他身份", async () => {
  const { event_id, edit } = activity();
  await edit();
  const ids = Array.from({ length: 5000 }, () => randomUUID());
  const submitted = ids.slice(0, 200);
  await db.insert(registrationAnswers).values(
    submitted.map((userId) => ({
      eventId: event_id,
      userId,
      version: 1,
      submissionId: randomUUID(),
      answers,
    })),
  );
  const statements: string[] = [];
  const observed = drizzle(memory.pg, {
    logger: {
      logQuery(query: string) {
        statements.push(query.toLowerCase());
      },
    },
  }) as unknown as Db;
  const api = createRosterApi(observed);
  const result = await api.beginRegistration({ event_id, user_ids: ids });
  expect(result).toEqual({ token: expect.any(String), eligible: submitted });
  expect(statements.filter((query) => query.startsWith("select")).length).toBeLessThanOrEqual(5);
  expect(statements.filter((query) => query.startsWith("select")).length).toBeGreaterThan(1);
}, 30_000);

it("数据库暂时不可用要失败，不退回到全部合格", async () => {
  const { begin } = activity();
  const query = vi.spyOn(db, "transaction").mockRejectedValueOnce(new Error("虚构的中断"));
  try {
    await expect(begin()).rejects.toMatchObject({ code: "unavailable" });
  } finally {
    query.mockRestore();
  }
});
