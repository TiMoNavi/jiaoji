import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { RegistrationEligibleIds } from "@jiaoji/schema";
import { rosterTransaction } from "../src/service/locking";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { registrationAnswers } from "../src/db";
import { copyRegistrationForm } from "../src/forms";
import { eligibleUsers, eraseRosterUser, removeEventRoster } from "../src/public";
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
  const form = fixture(db);
  const event_id = form.event.id;
  const check = (ids = [first]) =>
    rosterTransaction({ db }, event_id, (tx) => eligibleUsers(tx, event_id, ids));
  const submit = (user = first, body: unknown = submission) =>
    form.request("POST", "/mine/submit", { user, body });
  return { ...form, event_id, check, submit };
}

it("无题入场与首次改题按同一把场次锁串行；不影响其他场次", async () => {
  const room = activity(),
    other = activity();
  expect(RegistrationEligibleIds.parse(await room.check([first, second]))).toEqual([first, second]);
  expect((await room.edit()).status).toBe(200);
  expect(await room.check([first, second])).toEqual([]);
  expect(await other.check()).toEqual([first]);
  expect((await other.edit()).status).toBe(200);
});

it("多批核验不留下临时表或可重复使用的令牌，每批按已提交的题版判断", async () => {
  const room = activity();
  const [a, b] = await Promise.all([room.check(), room.check([second])]);
  expect(a).toEqual([first]);
  expect(b).toEqual([second]);
  expect((await room.edit()).status).toBe(200);
  expect(await room.check()).toEqual([]);
  const tables = await memory.pg.query(
    "select table_name from information_schema.tables where table_schema='roster' and table_name in ('registration_checks','claim_reservations')",
  );
  expect(tables.rows).toEqual([]);
});

it("草稿和另一场提交都不算本场答卷", async () => {
  const { check, edit, request } = activity(),
    other = activity();
  await edit();
  await other.edit();
  await other.submit();
  await request("PUT", "/mine/draft", { body: { version: 1, answers } });
  expect(await check()).toEqual([]);
  expect(await other.check()).toEqual([first]);
  expect((await edit({ ...change, version: 1 })).status).toBe(200);
});

it("按当前必填，批量和单人同口径。兼容修订沿用旧答案，换题后不能绕过", async () => {
  const { check: begin, edit, submit, complete } = activity();
  await edit();
  expect((await submit()).status).toBe(200);
  const questions = [text, { ...text, id: "optional", required: false }];
  await edit({ ...change, version: 1, questions });
  expect((await submit(second, { ...submission, version: 2, answers: [writing] })).status).toBe(
    200,
  );
  const check = await begin([second, randomUUID(), first]);
  expect(check).toEqual([second, first]);
  expect(await complete(first)).toBe(true);
  expect(await complete(second)).toBe(true);
  const next = { ...change, version: 2, questions: [{ ...text, label: "想看哪一座纸桥" }] };
  expect((await edit(next)).status).toBe(200);
  expect(await begin([first, second])).toEqual([]);
  expect(await complete(second)).toBe(false);
});

it("同一场的其他用户仍可提交，后续批次采用最新答案", async () => {
  const { check, edit, submit } = activity();
  await edit();
  await submit();
  expect(await check([second, first])).toEqual([first]);
  expect((await submit(second)).status).toBe(200);
  expect(await check([second, first])).toEqual([second, first]);
});

it.each([false, true])(
  "只有选填或未启用时不强制答题，切换后重查（enabled=%s）",
  async (enabled) => {
    const { check, edit } = activity();
    await edit({ version: 0, enabled, questions: [{ ...text, required: !enabled }] });
    expect(await check([second, first])).toEqual([second, first]);
    expect((await edit({ ...change, version: 1 })).status).toBe(200);
    expect(await check()).toEqual([]);
  },
);

it("复制首版和入场按场次串行，已有题版可幂等重试", async () => {
  const source = activity(),
    target = activity();
  await source.edit();
  const copy = () => copyRegistrationForm(db, source.event_id, target.event_id);
  expect(await target.check()).toEqual([first]);
  await copy();
  expect(await target.complete()).toBe(false);
  await target.submit();
  expect(await target.check()).toEqual([first]);
  await copy();
  expect(await target.complete()).toBe(true);
  expect((await target.edit({ ...change, version: 1 })).status).toBe(200);
});

it("申请与改题交错时，入场事务结束前题版不变，随后立即使用新题", async () => {
  const room = activity();
  let edit: Promise<Response> | undefined;
  let finished = false;
  await rosterTransaction({ db }, room.event_id, async (tx) => {
    expect(await eligibleUsers(tx, room.event_id, [first])).toEqual([first]);
    edit = room.edit().then((value) => {
      finished = true;
      return value;
    });
    expect(await eligibleUsers(tx, room.event_id, [first])).toEqual([first]);
    expect(finished).toBe(false);
  });
  expect((await edit)?.status).toBe(200);
  expect(await room.check()).toEqual([]);
});

it("核验中途出错回滚，下一次不依赖过期时钟和清理任务", async () => {
  const room = activity();
  await expect(
    rosterTransaction({ db }, room.event_id, async (tx) => {
      await eligibleUsers(tx, room.event_id, [first]);
      throw new Error("模拟写入失败");
    }),
  ).rejects.toThrow("模拟写入失败");
  expect((await room.edit()).status).toBe(200);
  expect(await room.check()).toEqual([]);
});

it("注销删除本人答卷，其他人的答卷保留，删活动一并清理", async () => {
  const { check, edit, submit, complete, event_id } = activity();
  await edit();
  await submit();
  await submit(second);
  expect(await check([first, second])).toEqual([first, second]);
  await eraseRosterUser(db, first);
  expect(await complete()).toBe(false);
  expect(await check([first, second])).toEqual([second]);
  await removeEventRoster(db, event_id);
  expect(await check([first, second])).toEqual([first, second]);
});

it("本地调用拒绝空批次、超限、重复和大小写伪重复", async () => {
  const { check } = activity();
  const user = "aaaaaaaa-1111-4aaa-8aaa-111111111111";
  for (const ids of [
    [],
    [user, user.toUpperCase()],
    [first, first],
    ["wrong"],
    Array.from({ length: 5001 }, () => randomUUID()),
  ]) {
    await expect(check(ids)).rejects.toMatchObject({ code: "validation_failed" });
  }
  expect(await check([user.toUpperCase()])).toEqual([user]);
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
  const result = await rosterTransaction({ db: observed }, event_id, (tx) =>
    eligibleUsers(tx, event_id, ids),
  );
  expect(result).toEqual(submitted);
  expect(statements.filter((query) => query.startsWith("select")).length).toBeLessThanOrEqual(5);
  expect(statements.filter((query) => query.startsWith("select")).length).toBeGreaterThan(1);
}, 30_000);

it("数据库暂时不可用要失败，不退回到全部合格", async () => {
  const { check } = activity();
  const query = vi.spyOn(db, "transaction").mockRejectedValueOnce(new Error("虚构的中断"));
  try {
    await expect(check()).rejects.toThrow("虚构的中断");
  } finally {
    query.mockRestore();
  }
});
