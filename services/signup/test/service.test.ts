import type { Db } from "@jiaoji/db";
import { expect, it, vi } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import { createSignupService } from "../src/service";

it("邀请码失效时不查询其他成员的资料，也不新增报名", async () => {
  const database = await createTestDb();
  try {
    const beginJoin = vi.fn(async () => ({ event: null, token: "no-event" }));
    const publishedUserIds = vi.fn(async () => ({ ids: [], public_ids: [] }));
    const cards = vi.fn(async () => new Map());
    const beginRegistration = vi.fn();
    const service = createSignupService(database.db as unknown as Db, {
      events: { gates: vi.fn(), beginJoin, finishJoin: async () => ({}) },
      rosters: { beginRegistration, finishRegistration: vi.fn() },
      publications: { publishedUserIds },
      cards,
    });
    await expect(service.join("访客", "expired")).rejects.toThrow("邀请码无效");
    expect(beginJoin).toHaveBeenCalledWith({ invite_code: "expired" });
    expect(publishedUserIds).not.toHaveBeenCalled();
    expect(cards).not.toHaveBeenCalled();
    expect(beginRegistration).not.toHaveBeenCalled();
  } finally {
    await database.pg.close();
  }
}, 30000);
