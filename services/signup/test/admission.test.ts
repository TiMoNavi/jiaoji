import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { outbox, type Db } from "@jiaoji/db";
import { and, eq } from "drizzle-orm";
import { createTestDb } from "@jiaoji/db/testing";
import type { EventGate } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it } from "vitest";
import { eventMembers } from "../src/db";
import { createSignupService } from "../src/service";
import { createSignupApi } from "../src/public";

const host = randomUUID();
const lower = "00000000-0000-4000-8000-000000000001";
const upper = "00000000-0000-4000-8000-000000000002";
let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => database?.pg.close());

async function admissions(status = "published", id: string = randomUUID()) {
  const gate: EventGate = {
    id,
    title: "纸艺工作坊",
    status,
    invite_code: "ABCDEF",
    join_policy: "open",
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    ends_at: null,
    capacity: 1,
    waitlist_enabled: false,
    created_at: "2027-04-11T00:00:00Z",
  };
  const service = createSignupService(db, {
    events: {
      gates: async () => ({ events: [gate] }),
      lockedGate: async () => gate,
    },
    rosters: formNotRequired,
    cards: async (ids) =>
      new Map(
        ids.map((id) => [
          id,
          {
            id,
            displayName: "参与者",
            handle: null,
            status: "active",
            avatarUpdatedAt: null,
          },
        ]),
      ),
  });
  await service.found(gate.id, host);
  return { eventId: gate.id, service, gate };
}

it("相同申请时间的旧记录按用户编号稳定排序，待审列表与批量放行相同", async () => {
  const { eventId, service } = await admissions();
  const createdAt = new Date("2027-04-11T02:00:00Z");
  await db.insert(eventMembers).values(
    [upper, lower].map((userId) => ({
      eventId,
      userId,
      state: "pending",
      createdAt,
    })),
  );
  const waiting = (await service.members(host, eventId)).filter(
    (member) => member.state === "pending",
  );
  expect(waiting.map((row) => row.user_id)).toEqual([lower, upper]);
  await service.admitPending(eventId);
  expect(await service.membership(eventId, lower)).toMatchObject({ state: "active" });
  expect(await service.membership(eventId, upper)).toMatchObject({ state: "pending" });
});

it("活动未发布时普通、名单与管理审批都不能新放行", async () => {
  const { eventId, service } = await admissions("draft");
  await db.insert(eventMembers).values({ eventId, userId: lower, state: "pending" });
  await expect(service.join(upper, "ABCDEF")).rejects.toMatchObject({ code: "not_found" });
  await expect(service.admit(upper, eventId, [])).rejects.toMatchObject({ code: "not_found" });
  await expect(service.setMember(host, eventId, lower, "approve")).rejects.toMatchObject({
    code: "not_found",
  });
  await service.admitPending(eventId);
  expect(await service.membership(eventId, lower)).toMatchObject({ state: "pending" });
  expect(await service.membership(eventId, upper)).toBeNull();
});

it("放回遗留的移出记录也不能继承旧职责", async () => {
  const { eventId, service } = await admissions();
  await db
    .insert(eventMembers)
    .values({ eventId, userId: lower, state: "removed", duties: ["admin", "judge"] });
  await service.setMember(host, eventId, lower, "approve");
  expect(await service.standing(eventId, lower)).toMatchObject({ role: "member", onsite: false });
  expect(await service.membership(eventId, lower)).toMatchObject({ duties: [] });
});

it("活动满员后换用大写编号重试批量放行，不会额外进人", async () => {
  const { eventId, service } = await admissions(
    "published",
    "abcdef00-0000-4000-8000-000000000001",
  );
  await db.insert(eventMembers).values([
    { eventId, userId: lower, state: "active" },
    { eventId, userId: upper, state: "pending" },
  ]);
  await service.admitPending(eventId.toUpperCase());
  expect(await service.membership(eventId, upper)).toMatchObject({ state: "pending" });
});

it("升级旧报名表会分别补发入场编号，保留成员、状态及职责", async () => {
  const { pg } = database;
  const migration = (name: string) =>
    readFileSync(new URL(`../migrations/${name}.sql`, import.meta.url), "utf8").replaceAll(
      '"signup"',
      '"signup_previous"',
    );
  await pg.exec(migration("0000_even_scourge"));
  await pg.exec(`INSERT INTO signup_previous.event_members (event_id,user_id,state,duties)
    VALUES ('${host}','${lower}','active','{judge}'), ('${host}','${upper}','removed','{}')`);
  await pg.exec(migration("0001_member_admission"));
  await pg.exec(migration("0002_decision_revision"));
  const { rows } = await pg.query<{
    user_id: string;
    admission_id: string;
    state: string;
    duties: string[];
  }>(
    "SELECT user_id, admission_id, state, duties FROM signup_previous.event_members WHERE decision_revision = 0 ORDER BY user_id",
  );
  expect(rows).toMatchObject([
    { user_id: lower, admission_id: expect.any(String), state: "active", duties: ["judge"] },
    { user_id: upper, admission_id: expect.any(String), state: "removed", duties: [] },
  ]);
  expect(rows[0]!.admission_id).not.toEqual(rows[1]!.admission_id);
});

it("直通和批量放行都不会复用上次已退出的入场编号", async () => {
  const { eventId, service, gate } = await admissions();
  const admission = async () =>
    (await service.roster(eventId)).find((row) => row.id === upper)?.admission_id;
  await service.join(upper, "ABCDEF");
  const first = await admission();
  await service.leave(upper, eventId);
  await service.admit(upper, eventId, ["guest"]);
  const second = await admission();
  await service.leave(upper, eventId);
  gate.join_policy = "approval";
  expect(await service.join(upper, "ABCDEF")).toEqual({ state: "pending" });
  gate.join_policy = "open";
  await service.admitPending(eventId);
  const third = await admission();
  expect(first).toBeDefined();
  expect(second).toBeDefined();
  expect(third).toBeDefined();
  expect(new Set([first, second, third]).size).toBe(3);
});

const formNotRequired = {
  eligibleUsers: async (_tx: unknown, _eventId: string, ids: string[]) => ids,
};

async function decisions(eventId: string) {
  const rows = await db
    .select()
    .from(outbox)
    .where(and(eq(outbox.topic, "notification.requested"), eq(outbox.key, eventId)))
    .orderBy(outbox.id);
  return rows.map((row) => row.payload);
}

const receipt = (eventId: string, version: number, recipient_ids: string[]) => ({
  kind: "approval",
  event_id: eventId,
  target_id: eventId,
  version,
  recipient_ids,
  occurred_at: expect.any(String),
});

it("审批决定只提醒申请者。被拒后再次获批使用不同版本，失败和重试不再通知", async () => {
  const { service, eventId, gate } = await admissions();
  gate.join_policy = "approval";
  await service.join(lower, "ABCDEF");
  await expect(service.setMember(upper, eventId, lower, "approve")).rejects.toThrow();
  expect(await decisions(eventId)).toEqual([]);
  await service.setMember(host, eventId, lower, "reject");
  await service.join(lower, "ABCDEF");
  await service.setMember(host, eventId, lower, "approve");
  await service.setMember(host, eventId, lower, "approve");
  expect(await decisions(eventId)).toEqual([
    receipt(eventId, 1, [lower]),
    receipt(eventId, 2, [lower]),
  ]);
  const active = (await service.roster(eventId)).find((row) => row.id === lower);
  expect(active).toMatchObject({ joined_at: expect.any(String) });
});

it("同一批里只通知实际放行的申请者，按各自的决定次数区分版本", async () => {
  const { service, eventId, gate } = await admissions();
  gate.join_policy = "approval";
  await service.join(lower, "ABCDEF");
  await service.setMember(host, eventId, lower, "reject");
  await service.join(lower, "ABCDEF");
  await service.join(upper, "ABCDEF");
  gate.join_policy = "open";
  await service.admitPending(eventId);
  await service.admitPending(eventId);
  expect(await decisions(eventId)).toEqual([
    receipt(eventId, 1, [lower]),
    receipt(eventId, 2, [lower]),
  ]);
  gate.capacity = 2;
  await service.admitPending(eventId);
  expect(await decisions(eventId)).toHaveLength(3);
  expect((await decisions(eventId))[2]).toEqual(receipt(eventId, 1, [upper]));
});

it("转为名单直通只给先前在等待的人发获批进度", async () => {
  const { service, eventId, gate } = await admissions();
  gate.join_policy = "approval";
  gate.capacity = 3;
  await service.join(upper, "ABCDEF");
  await service.admit(upper, eventId, []);
  await service.admit(upper, eventId, ["guest"]);
  await service.admit(lower, eventId, []);
  expect(await decisions(eventId)).toEqual([receipt(eventId, 1, [upper])]);
});

it("本人退出不用收通知，管理者移出和放回各更新一次", async () => {
  const { service, eventId } = await admissions();
  await service.join(upper, "ABCDEF");
  await service.leave(upper, eventId);
  await service.join(upper, "ABCDEF");
  await service.setMember(host, eventId, upper, "remove");
  await service.setMember(host, eventId, upper, "approve");
  expect(await decisions(eventId)).toEqual([
    receipt(eventId, 1, [upper]),
    receipt(eventId, 2, [upper]),
  ]);
});

async function managedWorkshop() {
  const fixture = await admissions();
  const { service, eventId, gate } = fixture;
  gate.capacity = null;
  const admin = randomUUID();
  await service.join(admin, "ABCDEF");
  await service.setDuties(host, eventId, admin, ["admin"]);
  await service.join(lower, "ABCDEF");
  await service.setMember(host, eventId, lower, "remove");
  gate.join_policy = "approval";
  await service.join(upper, "ABCDEF");
  gate.registration_paused = true;
  return { ...fixture, admin };
}

const stopped = { code: "conflict", message: expect.stringContaining("停止") };

it("创建者注销挡住管理员审批、放回和名单直通，已入场和待审者仍能看原状态", async () => {
  const { service, eventId, admin, gate } = await managedWorkshop();
  gate.admissions_closed = true;
  const prior = await decisions(eventId);
  await expect(service.setMember(admin, eventId, upper, "approve")).rejects.toMatchObject(stopped);
  await expect(service.setMember(admin, eventId, lower, "approve")).rejects.toMatchObject(stopped);
  await expect(service.admit(upper, eventId, ["judge"])).rejects.toMatchObject(stopped);
  const fresh = randomUUID();
  await expect(service.admit(fresh, eventId, ["guest"])).rejects.toMatchObject(stopped);
  await expect(service.join(fresh, "ABCDEF")).rejects.toMatchObject(stopped);
  expect(await service.membership(eventId, fresh)).toBeNull();
  expect(await service.membership(eventId, lower)).toMatchObject({ state: "removed" });
  expect(await service.join(upper, "ABCDEF")).toEqual({ state: "pending" });
  expect(await service.join(admin, "ABCDEF")).toEqual({ state: "active" });
  expect(await decisions(eventId)).toEqual(prior);
  await service.setMember(admin, eventId, upper, "reject");
  expect(await service.membership(eventId, upper)).toMatchObject({ state: "left" });
});

it("创建者注销后改直进或清空普通暂停，也不能批量批准或重新申请", async () => {
  const { service, eventId, admin, gate } = await managedWorkshop();
  gate.admissions_closed = true;
  gate.registration_paused = false;
  gate.join_policy = "open";
  await service.admitPending(eventId);
  expect(await service.membership(eventId, upper)).toMatchObject({ state: "pending" });
  await service.leave(admin, eventId);
  await expect(service.join(admin, "ABCDEF")).rejects.toMatchObject(stopped);
  await expect(service.admit(admin, eventId, [])).rejects.toMatchObject(stopped);
  expect(await service.membership(eventId, admin)).toMatchObject({ state: "left", duties: [] });
});

it("普通暂停仍允许已申请者获批、放回和名单直通，包括超额与逾期直通", async () => {
  const { service, eventId, admin, gate } = await managedWorkshop();
  const fresh = randomUUID();
  await expect(service.join(fresh, "ABCDEF")).rejects.toMatchObject({ code: "conflict" });
  await service.setMember(admin, eventId, upper, "approve");
  await service.setMember(admin, eventId, lower, "approve");
  gate.capacity = 1;
  gate.join_deadline = "2020-01-01T00:00:00Z";
  await service.admit(fresh, eventId, ["guest"]);
  expect(await service.membership(eventId, fresh)).toMatchObject({
    state: "active",
    duties: ["guest"],
  });
  expect(await service.counts([eventId])).toEqual([{ event_id: eventId, active: 4, pending: 0 }]);
});

it("明确选场只核准已发布且已入场的原场，结束和再次入场可区分", async () => {
  const { service, eventId, gate } = await admissions("draft");
  const api = createSignupApi(service);
  const entry = (user_id: string) =>
    api.standing({ user_id, event_id: eventId, verify_event: true });
  await expect(api.standing({ user_id: host, event_id: eventId })).resolves.toEqual({
    standing: { role: "organizer", participant: false, onsite: true },
  });
  await expect(entry(host)).resolves.toEqual({ standing: null });
  gate.status = "published";
  await db.insert(eventMembers).values({ eventId, userId: lower, state: "pending" });
  await expect(entry(lower)).resolves.toEqual({ standing: null });
  await service.setMember(host, eventId, lower, "approve");
  const first = await entry(lower);
  expect(first.standing?.event).not.toHaveProperty("entrances");
  gate.entrances = { people: false, profile: true };
  expect((await entry(lower)).standing?.event?.entrances).toEqual({ people: false });
  gate.entrances = { profile: false };
  expect((await entry(lower)).standing?.event?.entrances).toEqual({ profile: false });
  expect(first.standing?.event).toMatchObject({
    id: eventId,
    ended: false,
    admission_id: expect.any(String),
  });
  await service.setMember(host, eventId, lower, "remove");
  await expect(entry(lower)).resolves.toEqual({ standing: null });
  await service.setMember(host, eventId, lower, "approve");
  expect((await entry(lower)).standing?.event?.admission_id).not.toBe(
    first.standing?.event?.admission_id,
  );
  gate.ends_at = "2001-01-01T00:00:00Z";
  await expect(entry(lower)).resolves.toMatchObject({
    standing: { event: { id: eventId, ended: true } },
  });
  gate.id = randomUUID();
  await expect(entry(lower)).resolves.toEqual({ standing: null });
});

it("允许重新报名只解除移出，仍按本场当前名额、暂停和审批规则申请", async () => {
  const { service, eventId, admin, gate } = await managedWorkshop();
  const allow = () => service.setMember(admin, eventId, lower, "allow_reapply");
  const apply = () => service.join(lower, "ABCDEF");
  gate.capacity = 1;
  const results = await Promise.allSettled([allow(), allow()]);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(await service.membership(eventId, lower)).toMatchObject({ state: "left", duties: [] });
  expect(await service.standing(eventId, lower)).toBeNull();
  expect(await decisions(eventId)).toEqual([
    receipt(eventId, 1, [lower]),
    receipt(eventId, 2, [lower]),
  ]);
  await expect(apply()).rejects.toThrow("暂时停止");
  gate.registration_paused = false;
  await expect(apply()).rejects.toThrow("名额");
  gate.capacity = 2;
  await expect(apply()).resolves.toEqual({ state: "pending" });
  await expect(allow()).rejects.toMatchObject({ code: "conflict" });
  expect(await service.membership(eventId, lower)).toMatchObject({ state: "pending" });
});

it("解除移出不能用于在场或待审成员，普通人无权操作，结束或停止报名后不误发通知", async () => {
  const { service, eventId, admin, gate } = await managedWorkshop();
  const before = await decisions(eventId);
  const allow = (actor: string, target = lower) =>
    service.setMember(actor, eventId, target, "allow_reapply");
  await expect(allow(host, admin)).rejects.toMatchObject({ code: "conflict" });
  await expect(allow(host, upper)).rejects.toMatchObject({ code: "conflict" });
  await expect(allow(lower)).rejects.toMatchObject({ code: "not_found" });
  gate.admissions_closed = true;
  await expect(allow(admin)).rejects.toMatchObject(stopped);
  gate.admissions_closed = false;
  gate.ends_at = "2001-01-01T00:00:00Z";
  await expect(allow(host)).rejects.toMatchObject({ code: "gone" });
  expect(await service.membership(eventId, lower)).toMatchObject({ state: "removed" });
  expect(await decisions(eventId)).toEqual(before);
});
