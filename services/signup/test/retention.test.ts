import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { expect, it, vi } from "vitest";
import { eventMembers } from "../src/db";
import { createSignupApi, createSignupService } from "../src/public";

it("导出提醒只发本场仍然在场的创建者和管理员，兼任职责只返回一次", async () => {
  const database = await createTestDb();
  try {
    const db = database.db as unknown as Db;
    const api = createSignupApi(
      createSignupService(db, {
        events: { gates: vi.fn(), beginJoin: vi.fn(), finishJoin: vi.fn() },
        rosters: { beginRegistration: vi.fn(), finishRegistration: vi.fn() },
        publications: { publishedUserIds: vi.fn() },
        cards: vi.fn(),
      }),
    );
    const eventId = randomUUID(),
      owner = randomUUID(),
      admin = randomUUID();
    const active = { eventId, state: "active" };
    await db.insert(eventMembers).values([
      { ...active, userId: owner, role: "organizer", duties: ["admin"] },
      { ...active, userId: admin, duties: ["staff", "admin"] },
      { ...active, userId: randomUUID(), duties: ["staff", "judge", "guest"] },
      { ...active, userId: randomUUID(), eventId: randomUUID(), role: "organizer" },
      ...["left", "pending", "removed"].map((state) => ({
        ...active,
        state,
        userId: randomUUID(),
        duties: ["admin"],
      })),
    ]);
    const { ids } = await api.managers({ event_id: eventId });
    expect(ids.sort()).toEqual([owner, admin].sort());
    expect(await api.managers({ event_id: randomUUID() })).toEqual({ ids: [] });
  } finally {
    await database.pg.close();
  }
}, 60000);
