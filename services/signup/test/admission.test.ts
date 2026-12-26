import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import type { EventGate } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it } from "vitest";
import { eventMembers } from "../src/db";
import { createSignupService } from "../src/service";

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
    created_at: "2027-04-11T00:00:00Z",
  };
  const service = createSignupService(db, {
    events: {
      gates: async () => ({ events: [gate] }),
      beginJoin: async () => ({ event: gate, token: randomUUID() }),
      finishJoin: async () => ({}),
    },
    rosters: { registrationComplete: async () => ({ complete: true }) },
    publications: { publishedUserIds: async () => ({ ids: [], public_ids: [] }) },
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
  return { eventId: gate.id, service };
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
