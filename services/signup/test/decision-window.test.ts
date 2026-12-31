import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { type EventGate, NotificationRequest } from "@jiaoji/schema";
import { eventMembers } from "../src/db";
import { createSignupApi } from "../src/public";
import { createSignupService } from "../src/service";

let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const owner = randomUUID(),
  guest = randomUUID(),
  other = randomUUID();
const time = "2030-03-10T00:00:00Z";
beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => database?.pg.close());

async function start(clock = () => new Date(time)) {
  const id = randomUUID();
  const gate: EventGate = {
    id,
    title: "纸艺工作坊",
    status: "published",
    invite_code: "FOLD23",
    join_policy: "approval",
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    ends_at: null,
    time_pending: true,
    capacity: 1,
    created_at: time,
  };
  const service = createSignupService(db, {
    clock,
    events: { gates: async () => ({ events: [gate] }), lockedGate: async () => gate },
    rosters: { eligibleUsers: async (_tx, _id, ids) => ids },
    cards: async (ids) =>
      new Map(
        ids.map((id) => [
          id,
          { id, status: "active", displayName: "小纸", handle: null, avatarUpdatedAt: null },
        ]),
      ),
  });
  await service.found(id, owner);
  const api = createSignupApi(service);
  const current = async () => (await api.membership({ event_id: id, user_id: guest })).member;
  return { id, gate, service, current, join: (user = guest) => service.join(user, "FOLD23") };
}

it("同毫秒先拒绝后重报候补，旧决定排除在外，补位保留本轮起始版本", async () => {
  const { id, gate, service, current, join } = await start();
  await join();
  await service.setMember(owner, id, guest, "reject");
  gate.join_policy = "open";
  await join(other);
  await join();
  const waiting = { state: "waitlisted", first_decision_version: 2 };
  expect(await current()).toMatchObject(waiting);
  await join();
  expect(await current()).toMatchObject(waiting);
  await service.leave(other, id);
  expect(await current()).toMatchObject({ state: "active", first_decision_version: 2 });
  const rows = await db
    .select()
    .from(outbox)
    .where(and(eq(outbox.key, id), eq(outbox.topic, "notification.requested")))
    .orderBy(outbox.id);
  expect(rows.map((row) => NotificationRequest.parse(row.payload))).toMatchObject([
    { kind: "approval", version: 1, recipient_ids: [guest] },
    { kind: "waitlist_promoted", version: 2, recipient_ids: [guest] },
  ]);
});

it("同一次获批、候补和递补的两条记录都有效，退出后经名单加入另开一轮", async () => {
  const { id, gate, service, current, join } = await start();
  gate.join_policy = "open";
  await join(other);
  gate.join_policy = "approval";
  await join();
  await service.setMember(owner, id, guest, "approve");
  expect(await current()).toMatchObject({ state: "waitlisted", first_decision_version: 1 });
  await service.leave(other, id);
  expect(await current()).toMatchObject({ state: "active", first_decision_version: 1 });
  await service.leave(guest, id);
  await service.admit(guest, id, []);
  expect(await current()).toMatchObject({ state: "active", first_decision_version: 3 });
  const all = await service.memberships(guest);
  expect(all.map((row) => row.event_id)).toContain(id);
  for (const row of all) expect(row).not.toHaveProperty("first_decision_version");
});

it("旧记录未明确切换申请前按已有时间判断", async () => {
  const { id, service, current, join } = await start();
  await db
    .insert(eventMembers)
    .values({ eventId: id, userId: guest, state: "active", decisionRevision: 3 });
  expect(await current()).not.toHaveProperty("first_decision_version");
  await service.leave(guest, id);
  await join();
  expect(await current()).toMatchObject({ state: "pending", first_decision_version: 4 });
});

async function waitingForAnswers() {
  const { gate, join, id, service } = await start();
  const next = randomUUID();
  const pending = randomUUID();
  gate.join_policy = "open";
  await join(other);
  for (const user of [guest, next]) expect(await join(user)).toEqual({ state: "waitlisted" });
  gate.join_policy = "approval";
  expect(await join(pending)).toEqual({ state: "pending" });
  gate.join_policy = "open";
  const api = createSignupApi(service);
  const state = async (user: string) => (await service.membership(id, user))?.state;
  return {
    gate,
    service,
    recheck: () => db.transaction((tx) => api.recheckAfterAnswers(tx, id)),
    states: () => Promise.all([guest, next, pending].map(state)),
  };
}

it("补交按原队列递补，没有空位时不插队，关闭新候补后仍补旧队列，不放行原待审", async () => {
  const { gate, recheck, states } = await waitingForAnswers();
  await recheck();
  expect(await states()).toEqual(["waitlisted", "waitlisted", "pending"]);
  gate.waitlist_enabled = false;
  gate.capacity = 2;
  await recheck();
  expect(await states()).toEqual(["active", "waitlisted", "pending"]);
  gate.capacity = null;
  await recheck();
  expect(await states()).toEqual(["active", "active", "pending"]);
});

it("补交不能抢走移出撤销期里给队首保留的名额", async () => {
  const { gate, service, recheck, states } = await waitingForAnswers();
  const decision = await service.requestAction({
    by: owner,
    eventId: gate.id,
    action: "remove",
    ids: [guest],
    undoable: true,
  });
  expect(decision).toBeDefined();
  gate.capacity = 2;
  await recheck();
  expect(await states()).toEqual(["waitlisted", "waitlisted", "pending"]);
});

it("开场、手动推进或创建者已停报时，即使有空位也不能因补交放人", async () => {
  const { gate, recheck, states } = await waitingForAnswers();
  gate.capacity = 2;
  gate.time_pending = false;
  gate.starts_at = time;
  await recheck();
  gate.starts_at = null;
  gate.untimed = true;
  await recheck();
  gate.untimed = false;
  gate.admissions_closed = true;
  await recheck();
  expect(await states()).toEqual(["waitlisted", "waitlisted", "pending"]);
});

async function expectWaiting(
  { id, service, current }: Awaited<ReturnType<typeof start>>,
  state: "pending" | "waitlisted",
) {
  const expected = { state, joined_at: null, duties: [] };
  expect(await current()).toMatchObject(expected);
  const mine = (await service.memberships(guest)).find((row) => row.event_id === id);
  expect(mine).toMatchObject(expected);
  const managed = (await service.members(owner, id)).find((row) => row.user_id === guest);
  expect(managed).toMatchObject(expected);
  const exported = (await service.report(id)).members.find((row) => row.id === guest);
  expect(exported).toMatchObject(expected);
  expect(await service.standing(id, guest, true)).toBeNull();
  expect((await service.roster(id)).map((row) => row.id)).not.toContain(guest);
}

it("重新待审和转候补都不显示旧入场时间，撤回后仍能核实曾入场", async () => {
  const scene = await start();
  const { id, service, current, join } = scene;
  await service.admit(guest, id, ["staff"]);
  await service.leave(guest, id);
  await service.admit(other, id, []);
  await join();
  await expectWaiting(scene, "pending");
  await service.setMember(owner, id, guest, "approve");
  await expectWaiting(scene, "waitlisted");
  await service.leave(guest, id);
  expect(await current()).toMatchObject({ state: "left", joined_at: new Date(time).toISOString() });
});

it("退出后直接排候补，补位和再次直接报名都使用本次入场时间和新编号", async () => {
  let now = Date.parse(time);
  const scene = await start(() => new Date(now));
  const { id, gate, service, join } = scene;
  gate.join_policy = "open";
  const admission = async () => {
    const row = (await service.roster(id)).find((item) => item.id === guest);
    expect(row).toMatchObject({
      joined_at: new Date(now).toISOString(),
      admission_id: expect.any(String),
    });
    return row?.admission_id;
  };
  await join();
  const first = await admission();
  await service.leave(guest, id);
  await join(other);
  now += 10_000;
  await join();
  await expectWaiting(scene, "waitlisted");
  now += 10_000;
  await service.leave(other, id);
  const second = await admission();
  await service.leave(guest, id);
  now += 10_000;
  await join();
  expect(new Set([first, second, await admission()]).size).toBe(3);
});
