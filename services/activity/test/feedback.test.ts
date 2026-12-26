import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { activityFeedback, feedbackTotals } from "../src/db";
import { eraseFeedback, expireFeedback, removeEventFeedback } from "../src/feedback";
import { blank, end, evaluation, liked, limit } from "./fixtures/evaluation";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

const forms = (eventId: string) =>
  db.select().from(activityFeedback).where(eq(activityFeedback.eventId, eventId));
const totals = (eventId: string) =>
  db.select().from(feedbackTotals).where(eq(feedbackTotals.eventId, eventId));

const masked = [{ title: "活动评价", metrics: [{ label: "分档人数", value: "少于 5" }] }];
function published(again = 0, venue = 0) {
  return [
    {
      title: "活动评价",
      metrics: [
        { label: "值得再来", value: String(again) },
        { label: "还可以", value: "0" },
        { label: "需要改善", value: "0" },
        { label: "流程", value: "0" },
        { label: "场地", value: String(venue) },
        { label: "找人", value: "0" },
      ],
    },
  ];
}

it("结束前不可答，按本场结束瞬间开放；结束时间缺失和异常不能提前打开", async () => {
  const room = evaluation(db);
  const user = room.guests[0]!;
  room.now.setTime(end - 1);
  expect(await room.mine(user)).toEqual({ state: "upcoming", ...blank });
  expect((await room.request(user, liked)).status).toBe(409);
  expect(await room.sections()).toEqual([]);
  room.now.setTime(end);
  expect(await room.mine(user, liked)).toEqual({ state: "open", ...liked, version: 1 });
  room.gate.ends_at = null;
  expect((await room.request(user, liked)).status).toBe(409);
  expect(await room.mine(user)).toEqual({ state: "upcoming", ...blank });
  room.gate.ends_at = "未知";
  expect((await room.request(user, liked)).status).toBe(409);
});

it("普通成员和兼任管理员用本次入场资格填写，创建者不能代填或查看逐人答案", async () => {
  const room = evaluation(db);
  const { guests, admin, host, request, people } = room;
  const user = guests[0]!;
  expect((await request("", liked)).status).toBe(401);
  expect((await request(randomUUID())).status).toBe(404);
  expect((await request(user, liked, "", "https://other.example")).status).toBe(403);
  expect((await request(host, liked)).status).toBe(403);
  expect((await request(host)).status).toBe(403);
  expect((await request(user, liked, "", undefined, randomUUID())).status).toBe(404);
  expect((await request(user, liked)).status).toBe(200);
  expect(await room.mine(admin)).toEqual({ state: "open", ...blank });
  expect((await request(admin, liked)).status).toBe(200);
  await expect(room.sections(user)).rejects.toMatchObject({ code: "forbidden" });
  await expect(room.sections(randomUUID())).rejects.toMatchObject({ code: "not_found" });
  room.gate.status = "draft";
  expect((await request(user)).status).toBe(404);
  room.gate.status = "published";
  people.delete(user);
  expect((await request(user)).status).toBe(404);
  expect((await request(user, liked)).status).toBe(404);
  people.set(user, undefined);
  expect((await request(user, liked)).status).toBe(409);
  people.set(user, randomUUID());
  expect(await room.mine(user)).toEqual({ state: "open", ...blank });
  expect((await request(user, { ...liked, version: 1 })).status).toBe(409);
  await room.mine(user, { ...liked, opinion: "okay" });
  expect(await totals(room.id)).toMatchObject([{ again: 1, okay: 1, venue: 2 }]);
});

it("拒绝昵称、原话、联系方式、跨人筛选和非法选项，错误中不回显输入", async () => {
  const room = evaluation(db);
  const user = room.guests[0]!;
  const text = "虚构留言，不应出现在错误详情";
  for (const extra of [
    { name: text },
    { message: text },
    { user_id: room.admin },
    { opinion: text },
    { topic: text },
    { version: -1 },
  ]) {
    const response = await room.request(user, { ...liked, ...extra });
    expect(response.status).toBe(422);
    expect(await response.text()).not.toContain(text);
  }
  for (const input of [undefined, liked]) {
    expect((await room.request(user, input, "?user_id=" + room.admin)).status).toBe(400);
  }
  expect(await forms(room.id)).toEqual([]);
});

it("并发重试只计一次，改答案撤掉旧票，迟到的另一版不能覆盖", async () => {
  const room = evaluation(db);
  const user = room.guests[0]!;
  const saved = await Promise.all([room.mine(user, liked), room.mine(user, liked)]);
  expect(saved).toEqual(Array(2).fill({ state: "open", ...liked, version: 1 }));
  const changed = { opinion: "improve", topic: "people", version: 1 } as const;
  expect((await room.mine(user, changed)).version).toBe(2);
  expect(await room.mine(user, changed)).toEqual({ ...changed, version: 2, state: "open" });
  expect((await room.request(user, liked)).status).toBe(409);
  expect(await totals(room.id)).toMatchObject([{ again: 0, improve: 1, people: 1, venue: 0 }]);
  expect(await forms(room.id)).toHaveLength(1);
  const conflicting = await Promise.all([
    room.request(user, { ...liked, version: 2 }),
    room.request(user, { ...blank, version: 2 }),
  ]);
  expect(conflicting.map((item) => item.status).sort()).toEqual([200, 409]);
  expect((await room.mine(user)).version).toBe(3);
});

it("两项都可跳过、独立选择、改动或撤回，不保留历史版本", async () => {
  const room = evaluation(db);
  const user = room.guests[0]!;
  expect(await room.mine(user, blank)).toEqual({ state: "open", ...blank });
  expect(await forms(room.id)).toHaveLength(0);
  await room.mine(user, { ...blank, topic: "process" });
  expect(await totals(room.id)).toMatchObject([{ process: 1, again: 0, okay: 0, improve: 0 }]);
  await room.mine(user, { ...blank, version: 1, opinion: "again" });
  expect(await totals(room.id)).toMatchObject([{ again: 1, process: 0, venue: 0, people: 0 }]);
  await room.mine(user, { ...blank, version: 2 });
  expect(await room.sections()).toEqual(published());
  expect(await forms(room.id)).toMatchObject([{ opinion: null, topic: null, version: 3 }]);
});

it.each([0, 1, 4, 5])("正数分组边界 %i，主办方只能看分档，管理员看同一份结果", async (count) => {
  const room = evaluation(db);
  for (const user of room.guests.slice(0, count)) await room.mine(user, liked);
  const result = count > 0 && count < 5 ? masked : published(count, count);
  expect(await room.sections()).toEqual(result);
  expect(await room.sections(room.admin)).toEqual(result);
});

it("大档加小档、少数未答和两项之间的差额都不能反推；零档不妨碍公开", async () => {
  const room = evaluation(db, 11);
  for (const user of room.guests.slice(0, 5)) await room.mine(user, liked);
  expect(await room.sections()).toEqual(published(5, 5));
  const sixth = room.guests[5]!;
  await room.mine(sixth, { ...liked, topic: null });
  expect(await room.sections()).toEqual(masked);
  await room.mine(sixth, { ...liked, version: 1, opinion: "okay" });
  expect(await room.sections()).toEqual(masked);
  await room.mine(sixth, { ...liked, version: 2 });
  expect(await room.sections()).toEqual(published(6, 6));
  await room.mine(room.guests[6]!, liked);
  expect(await room.sections()).toEqual(masked);
});

it("注销只删本人的临时记录，保留无身份、无时间、无交叉配对的匿名计数", async () => {
  const room = evaluation(db);
  const user = room.guests[0]!;
  for (const guest of room.guests) await room.mine(guest, liked);
  const before = await room.sections();
  await db.transaction(async (tx) => {
    await eraseFeedback(tx, user);
    await eraseFeedback(tx, user);
  });
  expect(await room.sections()).toEqual(before);
  const left = await forms(room.id);
  expect(left).toHaveLength(4);
  expect(left.map((row) => row.userId)).not.toContain(user);
  expect(await totals(room.id)).toEqual([
    {
      eventId: room.id,
      again: 5,
      okay: 0,
      improve: 0,
      process: 0,
      venue: 5,
      people: 0,
    },
  ]);
});

it("满 30 天立即挡旧链接，清理重试不增加总数，删场不影响别场", async () => {
  const first = evaluation(db),
    second = evaluation(db);
  first.gates.push(second.gate);
  for (const room of [first, second]) await room.mine(room.guests[0]!, liked);
  const user = first.guests[0]!;
  first.now.setTime(limit - 1);
  expect((await first.mine(user)).opinion).toBe("again");
  expect(await expireFeedback(first.runtime)).toBe(0);
  first.now.setTime(limit);
  second.gate.ends_at = new Date(end + 1).toISOString();
  expect(await first.mine(user)).toEqual({ state: "closed", ...blank });
  expect((await first.request(user, liked)).status).toBe(409);
  expect(await expireFeedback(first.runtime)).toBe(1);
  expect(await expireFeedback(first.runtime)).toBe(0);
  expect(await forms(first.id)).toEqual([]);
  expect(await totals(first.id)).toMatchObject([{ again: 1, venue: 1 }]);
  expect(await first.sections()).toEqual(masked);
  expect(await forms(second.id)).toHaveLength(1);
  await db.transaction(async (tx) => {
    await removeEventFeedback(tx, first.id);
    await removeEventFeedback(tx, first.id);
  });
  expect(await totals(first.id)).toEqual([]);
  expect(await totals(second.id)).toHaveLength(1);
  await db.transaction((tx) => removeEventFeedback(tx, second.id));
  expect(await forms(second.id)).toEqual([]);
});

it("上游不可用或活动对不上不误删，恢复后按最新结束时间清理", async () => {
  const room = evaluation(db);
  await room.mine(room.guests[0]!, liked);
  room.now.setTime(limit);
  const { events } = room.runtime;
  const lookup = events.gates;
  events.gates = async () => {
    throw Error("暂时拿不到活动");
  };
  await expect(expireFeedback(room.runtime)).rejects.toThrow();
  events.gates = async () => ({ events: [{ ...room.gate, id: randomUUID() }] });
  expect(await expireFeedback(room.runtime)).toBe(0);
  expect(await forms(room.id)).toHaveLength(1);
  events.gates = lookup;
  expect(await expireFeedback(room.runtime)).toBe(1);
  expect(await forms(room.id)).toHaveLength(0);
});

it("新入场后的第一次提交不会重用老版本号，迟到的上一轮修改不能覆盖", async () => {
  const { mine, request, guests, people } = evaluation(db);
  const user = guests[0]!;
  const original = await mine(user, liked);
  people.set(user, randomUUID());
  expect(await mine(user)).toEqual({ state: "open", ...blank });
  const current = await mine(user, { ...liked, topic: "people" });
  const delayed = { ...liked, version: original.version, opinion: "improve" };
  expect((await request(user, delayed)).status).toBe(409);
  expect(await mine(user)).toEqual(current);
});

it("创建者在草稿报告里不见评价项，结束后管理身份失效则拒绝统计", async () => {
  const room = evaluation(db);
  room.gate.status = "draft";
  expect(await room.sections()).toEqual([]);
  room.gate.status = "published";
  expect(await room.sections(room.admin)).toEqual(published());
  room.people.delete(room.admin);
  await expect(room.sections(room.admin)).rejects.toMatchObject({ code: "not_found" });
});

it("等待写锁时刚好过期也不能落库，读期间到期不返回旧答卷", async () => {
  const room = evaluation(db);
  const user = room.guests[0]!;
  await room.mine(user, liked);
  let now = limit - 1;
  room.runtime.clock = () => new Date(now++);
  expect((await room.request(user, { ...blank, version: 1 })).status).toBe(409);
  expect(await totals(room.id)).toMatchObject([{ again: 1, venue: 1 }]);
  now = limit - 1;
  expect(await room.mine(user)).toEqual({ state: "closed", ...blank });
});

it("已失去本场权限或上游故障时不读写，不能以另一人的在场证明代替", async () => {
  const room = evaluation(db);
  const user = room.guests[0]!;
  room.signups.roster = async () => ({
    members: [{ id: room.admin, role: "member", admission_id: randomUUID() }],
  });
  expect((await room.request(user, liked)).status).toBe(404);
  room.signups.roster = async () => {
    throw Error("虚构上游错误");
  };
  const denied = await room.request(user, liked);
  expect(denied.status).toBe(503);
  expect(await denied.text()).not.toContain("虚构上游错误");
  await expect(room.sections()).rejects.toMatchObject({ code: "unavailable" });
  expect(await forms(room.id)).toEqual([]);
});

it("超过一批活动时仍能清完，缺失、重复冲突与截止未到的活动留待再核对", async () => {
  const room = evaluation(db);
  const events = Array.from({ length: 105 }, () => ({ ...room.gate, id: randomUUID() }));
  const [missing, conflict, future] = events;
  room.gates.push(...events.slice(1), { ...conflict!, ends_at: null });
  future!.ends_at = new Date(end + 1).toISOString();
  await db.insert(activityFeedback).values(
    events.map((event) => ({
      eventId: event.id,
      userId: randomUUID(),
      admissionId: randomUUID(),
      version: 2,
      opinion: null,
      topic: null,
    })),
  );
  room.now.setTime(limit);
  expect(await expireFeedback(room.runtime)).toBe(102);
  for (const gate of [missing!, conflict!, future!]) expect(await forms(gate.id)).toHaveLength(1);
  room.gates.pop();
  room.gates.push(missing!);
  room.now.setTime(limit + 1);
  expect(await expireFeedback(room.runtime)).toBe(3);
});
