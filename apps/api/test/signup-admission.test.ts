import { randomUUID } from "node:crypto";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { users } from "@jiaoji/identity/db";
import type { EventEdit } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { createEventModule, createSignupApi } from "./support/local/events";

const origin = "https://admission.test";
const host = randomUUID();
const first = randomUUID();
const second = randomUUID();
const third = randomUUID();
const endsAt = "2027-04-12T10:00:00.000Z";
const deadline = "2027-04-12T06:00:00.000Z";
let now: Date;
const clock = () => now;
let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let api: ReturnType<typeof createEventModule>["service"];
let signups: ReturnType<typeof createSignupApi>;
let app: ReturnType<typeof createApp>["app"];

beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
  const events = createEventModule(
    db,
    async (request) => request.headers.get("X-Test-User"),
    origin,
    { clock },
  );
  api = events.service;
  signups = createSignupApi(db, clock);
  app = createApp([events.register]).app;
  await db.insert(users).values(
    [host, first, second, third].map((id, index) => ({
      id,
      displayName: ["主办人", "阿禾", "小弦", "云朵"][index]!,
      handle: `member${index}`,
    })),
  );
}, 60_000);

afterAll(async () => database?.pg.close());
beforeEach(() => {
  now = new Date("2027-04-11T03:00:00.000Z");
});

async function published(extra: EventEdit = {}) {
  const draft = await api.create(host, {
    title: "周末纸艺工作坊",
    description: "组队完成一件纸艺作品",
    location: "手工教室",
    starts_at: "2027-04-12T08:00:00.000Z",
    ends_at: endsAt,
    ...extra,
  });
  const { id, code } = await api.publish(host, draft.id);
  if (!code) throw new Error("发布后应有邀请码");
  return { id, code };
}

async function changes(eventId: string) {
  const rows = await db
    .select()
    .from(outbox)
    .where(and(eq(outbox.key, eventId), eq(outbox.topic, "event.member.changed")))
    .orderBy(outbox.id);
  return rows.map((row) => row.payload);
}

const member = async (eventId: string, userId: string) =>
  (await signups.membership({ event_id: eventId, user_id: userId })).member;

it("被拒后重新申请排在新申请时间，管理名单和切换直进按同一顺序放行", async () => {
  const { id, code } = await published({
    join_policy: "approval",
    capacity: 1,
    waitlist_enabled: false,
  });
  await api.join(first, code);
  await api.setMember(host, id, first, "reject");
  now = new Date("2027-04-11T04:00:00Z");
  await api.join(second, code);
  now = new Date("2027-04-11T05:00:00Z");
  await api.join(first, code);
  await api.join(second, code);
  const waiting = (await api.members(host, id)).filter((item) => item.state === "pending");
  expect(waiting.map((item) => item.user_id)).toEqual([second, first]);
  await api.update(host, id, { join_policy: "open" });
  await signups.admitPending({ event_id: id });
  expect(await member(id, first)).toMatchObject({ state: "pending" });
  expect(await member(id, second)).toMatchObject({ state: "active" });
  expect(await changes(id)).toHaveLength(5);
});

it.each(["approval", "open"] as const)(
  "并发重复申请 %s 只产生一次状态变更，满员再点返回本人状态",
  async (join_policy) => {
    const { id, code } = await published({ join_policy, capacity: 1 });
    const result = await Promise.all([api.join(first, code), api.join(first, code)]);
    const state = join_policy === "approval" ? "pending" : "active";
    expect(result).toEqual([{ state }, { state }]);
    expect(await changes(id)).toHaveLength(1);
    if (state === "pending") {
      await api.setMember(host, id, first, "approve");
      await api.setMember(host, id, first, "approve");
    }
    expect(await api.join(first, code)).toEqual({ state: "active" });
    expect(await api.get(host, id)).toMatchObject({ member_count: 1, pending_count: 0 });
    expect(await changes(id)).toHaveLength(state === "pending" ? 2 : 1);
  },
);

it.each(["open", "approval"] as const)(
  "关闭候补后两人同时争最后一席 %s 只放行一人，未通过者没有场内权限",
  async (join_policy) => {
    const { id, code } = await published({ join_policy, capacity: 1, waitlist_enabled: false });
    const approval = join_policy === "approval";
    if (approval) {
      await api.join(first, code);
      await api.join(second, code);
    }
    const people = [first, second];
    const results = await Promise.allSettled(
      people.map((user) =>
        approval ? api.setMember(host, id, user, "approve") : api.join(user, code),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "conflict", message: "名额已满" },
    });
    const other = people[results.findIndex((r) => r.status === "rejected")]!;
    expect(await signups.standing({ event_id: id, user_id: other })).toEqual({ standing: null });
    expect(await api.get(host, id)).toMatchObject({
      member_count: 1,
      pending_count: approval ? 1 : 0,
    });
    expect(await changes(id)).toHaveLength(approval ? 3 : 1);
  },
);

it.each(["open", "approval"] as const)(
  "限额默认排候补，%s 额满后重试不重复排队，入场前不能参加，空位按顺序补一人",
  async (join_policy) => {
    const { id, code } = await published({ join_policy, capacity: 1 });
    for (const user of [first, second, third]) {
      const result = await api.join(user, code);
      if (join_policy === "approval") {
        expect(result.state).toBe("pending");
        await api.setMember(host, id, user, "approve");
      }
    }
    expect(await member(id, first)).toMatchObject({ state: "active" });
    const before = await changes(id);
    for (const user of [second, third]) {
      expect(await api.join(user, code)).toEqual({ state: "waitlisted" });
      expect(await signups.standing({ event_id: id, user_id: user })).toEqual({ standing: null });
    }
    expect(await changes(id)).toEqual(before);
    expect(await api.get(host, id)).toMatchObject({
      member_count: 1,
      pending_count: 0,
      waitlisted_count: 2,
    });
    await api.leave(first, id);
    expect(await member(id, second)).toMatchObject({ state: "active" });
    expect(await member(id, third)).toMatchObject({ state: "waitlisted" });
    expect(await api.get(host, id)).toMatchObject({ member_count: 1, waitlisted_count: 1 });
  },
);

it("移出不能靠退出、普通申请或名单直通绕过，放回后不恢复原管理权", async () => {
  const { id, code } = await published({ capacity: 1, waitlist_enabled: false });
  await api.join(first, code);
  await api.setDuties(host, id, first, ["admin", "staff"]);
  await api.setMember(host, id, first, "remove");
  await api.leave(first, id);
  await expect(api.join(first, code)).rejects.toMatchObject({ code: "forbidden" });
  await expect(api.admit(first, id, ["guest"])).rejects.toMatchObject({ code: "forbidden" });
  await api.join(second, code);
  await expect(api.setMember(host, id, first, "approve")).rejects.toThrow("名额已满");
  await api.leave(second, id);
  await api.setMember(host, id, first, "approve");
  expect(await member(id, first)).toMatchObject({ state: "active", duties: [] });
  await expect(api.members(first, id)).rejects.toMatchObject({ code: "not_found" });
});

it("退出再申请按新规则排队，待审本人不能审批、查看名单或读内部成员", async () => {
  const { id, code } = await published();
  await api.join(first, code);
  await api.setDuties(host, id, first, ["staff"]);
  await api.leave(first, id);
  await api.update(host, id, { join_policy: "approval" });
  expect(await api.join(first, code)).toEqual({ state: "pending" });
  expect(await member(id, first)).toMatchObject({ state: "pending", duties: [], joined_at: null });
  await expect(api.setMember(first, id, first, "approve")).rejects.toMatchObject({
    code: "not_found",
  });
  await expect(api.members(first, id)).rejects.toMatchObject({ code: "not_found" });
  expect(await api.people(code, first)).toMatchObject({ visible: false, items: [] });
  await api.admit(second, id, []);
  await api.setDuties(host, id, second, ["admin"]);
  await api.setMember(second, id, first, "approve");
  expect(await member(id, first)).toMatchObject({ state: "active", duties: [] });
});

it("报名暂停或到达截止时刻后拒绝普通报名，名单核验直通可以超额且重试不多写", async () => {
  const { id, code } = await published({
    capacity: 1,
    registration_paused: true,
    join_deadline: deadline,
  });
  await expect(api.join(first, code)).rejects.toThrow("暂时停止");
  await api.admit(second, id, ["guest"]);
  await api.update(host, id, { registration_paused: false });
  now = new Date(deadline);
  await expect(api.join(first, code)).rejects.toThrow("报名已经截止");
  await api.admit(first, id, ["staff"]);
  await api.admit(first, id, ["staff"]);
  expect(await api.get(host, id)).toMatchObject({ member_count: 2 });
  expect(await member(id, first)).toMatchObject({ state: "active", duties: ["staff"] });
  expect(await changes(id)).toHaveLength(2);
});

it.each([0, 1])("活动结束后 %i 毫秒，审批和放回均不能新增入场", async (offset) => {
  const { id, code } = await published({ join_policy: "approval" });
  await api.join(first, code);
  await api.admit(second, id, []);
  await api.setMember(host, id, second, "remove");
  now = new Date(Date.parse(endsAt) + offset);
  for (const target of [first, second]) {
    await expect(api.setMember(host, id, target, "approve")).rejects.toMatchObject({
      code: "gone",
    });
  }
  expect(await member(id, first)).toMatchObject({ state: "pending" });
  expect(await member(id, second)).toMatchObject({ state: "removed" });
  expect(await changes(id)).toHaveLength(3);
});

it("活动刚好结束不能普通加入、名单直通或批量放行，已在场的人保留原状态", async () => {
  const { id, code } = await published({ join_policy: "approval" });
  await api.join(first, code);
  now = new Date(Date.parse(endsAt) - 1);
  await api.admit(second, id, []);
  now = new Date(endsAt);
  expect(await api.join(second, code)).toEqual({ state: "active" });
  await expect(api.join(third, code)).rejects.toMatchObject({ code: "gone" });
  await expect(api.admit(third, id, [])).rejects.toMatchObject({ code: "gone" });
  await api.update(host, id, { join_policy: "open" });
  await signups.admitPending({ event_id: id });
  expect(await member(id, first)).toMatchObject({ state: "pending" });
  expect(await member(id, third)).toBeNull();
  expect(await changes(id)).toHaveLength(2);
});

it("前端自报身份、管理员职责或已核验不能跳过审批，必须以本人的会话为准", async () => {
  const { id, code } = await published({ join_policy: "approval" });
  const request = (user?: string) =>
    app.request(`${origin}/api/invites/${code}/join`, {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        ...(user ? { "X-Test-User": user } : {}),
      },
      body: JSON.stringify({ user_id: second, approved: true, duties: ["admin"], verified: true }),
    });
  expect((await request()).status).toBe(401);
  expect(await (await request(first)).json()).toEqual({ state: "pending" });
  expect(await member(id, first)).toMatchObject({ state: "pending", duties: [] });
  expect(await member(id, second)).toBeNull();
});
