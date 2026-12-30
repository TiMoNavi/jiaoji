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

async function start() {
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
    clock: () => new Date(time),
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
