import { randomUUID } from "node:crypto";
import type { EventGate } from "@jiaoji/schema";
import { and, eq } from "drizzle-orm";
import { eventMembers } from "../src/db";
import type { Db } from "@jiaoji/db";
import { expect, it, vi } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import { createSignupService } from "../src/service";

it("邀请码失效时不查询其他成员的资料，也不新增报名", async () => {
  const database = await createTestDb();
  try {
    const gates = vi.fn(async () => ({ events: [] }));
    const cards = vi.fn(async () => new Map());
    const eligibleUsers = vi.fn();
    const service = createSignupService(database.db as unknown as Db, {
      events: { gates, lockedGate: vi.fn() },
      rosters: { eligibleUsers },
      cards,
    });
    await expect(service.join("访客", "expired")).rejects.toThrow("邀请码无效");
    expect(gates).toHaveBeenCalledWith({ invite_code: "expired" });
    await expect(service.people("expired", null)).rejects.toThrow();
    expect(cards).not.toHaveBeenCalled();
    expect(eligibleUsers).not.toHaveBeenCalled();
  } finally {
    await database.pg.close();
  }
}, 30000);

async function setupEvent() {
  const database = await createTestDb();
  const db = database.db as unknown as Db;
  const [host, lower, eventId] = [randomUUID(), randomUUID(), randomUUID()] as const;
  const gate: EventGate = {
    id: eventId,
    title: "纸艺工作坊",
    status: "published",
    invite_code: "ABCDEF",
    join_policy: "open",
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    ends_at: null,
    capacity: 1,
    created_at: "2027-04-11T00:00:00Z",
  };

  const gates = vi.fn(async () => ({ events: [] }));
  const service = createSignupService(db, {
    events: { gates, lockedGate: async () => gate },
    rosters: { eligibleUsers: vi.fn() },
    cards: vi.fn(),
  });
  return { database, db, gate, host, lower, eventId, gates, service };
}

it("现场事务内直接核对最新身份、当次入场和场次，不借另一条连接", async () => {
  const { database, db, gate, host, lower, eventId, gates, service } = await setupEvent();
  try {
    await service.found(eventId, host);
    await db.transaction(async (tx) => {
      await tx
        .insert(eventMembers)
        .values({ eventId, userId: lower, state: "active", role: "member" });
      const list = await service.roster(eventId, tx);
      const admission = list.find((entry) => entry.id === lower)?.admission_id;
      expect(admission).toBeTruthy();
      const read = (userId: string, verify = false) =>
        service.standing(eventId, userId, verify, tx);
      expect(await read(lower, true)).toMatchObject({ event: { admission_id: admission } });
      expect(await read(lower)).not.toHaveProperty("event");
      gate.status = "draft";
      expect(await read(host)).toMatchObject({ role: "organizer" });
      expect(await read(host, true)).toBeNull();
      expect(await read(lower)).toBeNull();
      gate.status = "published";
      await tx
        .update(eventMembers)
        .set({ state: "pending" })
        .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, lower)));
      expect(await read(lower)).toBeNull();
      expect((await service.roster(eventId, tx)).map((entry) => entry.id)).not.toContain(lower);
    });
    expect(gates).not.toHaveBeenCalled();
  } finally {
    await database.pg.close();
  }
}, 30000);
