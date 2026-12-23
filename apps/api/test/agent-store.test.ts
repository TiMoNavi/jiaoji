import { randomUUID } from "node:crypto";
import { conversations } from "@jiaoji/agent/db";
import { users } from "@jiaoji/identity/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAgentStore } from "@jiaoji/agent/store";

describe("agent 对话存储", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let db: Db;

  beforeAll(async () => {
    testDb = await createTestDb();
    db = testDb.db as unknown as Db;
  });
  afterAll(async () => testDb?.pg.close());

  it("只允许本人删除对话，并以软删除隐藏历史", async () => {
    const userId = randomUUID();
    const otherId = randomUUID();
    const conversationId = randomUUID();
    await db.insert(users).values([
      { id: userId, displayName: "本人", ageBand: "adult" },
      { id: otherId, displayName: "其他人", ageBand: "adult" },
    ]);
    await db.insert(conversations).values({ id: conversationId, userId, module: "event" });

    const store = createAgentStore(db);
    expect(await store.remove(conversationId, otherId)).toBe(false);
    expect(await store.owner(conversationId)).toBe(userId);
    expect(await store.remove(conversationId, userId)).toBe(true);
    expect(await store.owner(conversationId)).toBeUndefined();
    expect(await store.remove(conversationId, userId)).toBe(false);

    const [row] = await db
      .select({ deletedAt: conversations.deletedAt })
      .from(conversations)
      .where(eq(conversations.id, conversationId));
    expect(row?.deletedAt).toBeInstanceOf(Date);
  });
});
