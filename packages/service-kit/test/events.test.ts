/** 需要一个真实的 Redis：设置 TEST_REDIS_URL。CI 里由服务容器提供。 */
import { randomUUID } from "node:crypto";
import { outbox, processedEvents, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { outboxMessage } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { pgTable, text, uuid } from "drizzle-orm/pg-core";
import { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createConsumer, purgeEvents, relayOutbox, type EventHandlers } from "../src";

const url = process.env.TEST_REDIS_URL;

/** 代表“消费者自己的业务表” */
const demoRows = pgTable("demo_rows", {
  id: uuid("id").primaryKey(),
  displayName: text("display_name").notNull(),
});

if (process.env.CI && !url) {
  it("CI 必须提供 Redis", () => expect.fail("缺少 TEST_REDIS_URL"));
}

describe.skipIf(!url)("领域事件投递", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let db: Db;
  let redis: Redis;
  let stream: string;

  beforeAll(async () => {
    testDb = await createTestDb();
    await testDb.pg.exec(
      "CREATE TABLE demo_rows (id uuid PRIMARY KEY, display_name text NOT NULL)",
    );
    db = testDb.db as unknown as Db;
    redis = new Redis(url!);
  }, 60_000);
  afterAll(async () => {
    redis?.disconnect();
    await testDb?.pg.close();
  });
  beforeEach(async () => {
    stream = `test:events:${randomUUID()}`;
    await db.delete(outbox);
    await db.delete(processedEvents);
  });

  const publish = (userId: string) =>
    db
      .insert(outbox)
      .values(
        outboxMessage("profile.published", userId, { user_id: userId, scope: "global", pub_no: 1 }),
      );
  const relay = () => relayOutbox({ db, redis, source: "core", stream });
  const consumer = async (name: string, handlers: EventHandlers, maxAttempts = 3) => {
    const c = createConsumer({
      db,
      redis,
      name,
      handlers,
      stream,
      maxAttempts,
      retryAfterMs: 0,
      onDeadLetter: () => {},
    });
    await c.ensureGroup();
    await c.ensureGroup();
    return c;
  };

  it("送达后标记 delivered_at，不重复投递，每个消费组各收一次", async () => {
    const userId = randomUUID();
    await publish(userId);
    expect(await relay()).toBe(1);
    expect(await relay()).toBe(0);
    const [row] = await db.select().from(outbox);
    expect(row!.deliveredAt).not.toBeNull();

    const seen: string[] = [];
    for (const name of ["match", "identity"]) {
      const c = await consumer(name, {
        "profile.published": async (event) => {
          seen.push(`${name}:${event.payload.user_id}`);
        },
      });
      await c.poll();
      await c.poll();
    }
    expect(seen).toEqual([`match:${userId}`, `identity:${userId}`]);
  });

  it("同一事件重复进流时只处理一次", async () => {
    await publish(randomUUID());
    await relay();
    await db.update(outbox).set({ deliveredAt: null });
    await relay();
    let handled = 0;
    const c = await consumer("match", {
      "profile.published": async () => {
        handled += 1;
      },
    });
    await c.poll();
    expect(handled).toBe(1);
  });

  it("失败时回滚处理函数的写入并重试", async () => {
    await publish(randomUUID());
    await relay();
    const id = randomUUID();
    let attempts = 0;
    const c = await consumer("match", {
      "profile.published": async (_event, tx) => {
        await tx.insert(demoRows).values({ id, displayName: "重试" });
        attempts += 1;
        if (attempts === 1) throw new Error("第一次失败");
      },
    });
    await c.poll();
    expect(await db.select().from(demoRows).where(eq(demoRows.id, id))).toHaveLength(0);
    await c.poll();
    expect(attempts).toBe(2);
    expect(await db.select().from(demoRows).where(eq(demoRows.id, id))).toHaveLength(1);
  });

  it("超过次数进死信，之后不再重试", async () => {
    await publish(randomUUID());
    await relay();
    let attempts = 0;
    const c = await consumer(
      "match",
      {
        "profile.published": async () => {
          attempts += 1;
          throw new Error("总是失败");
        },
      },
      2,
    );
    for (let i = 0; i < 4; i += 1) await c.poll();
    expect(attempts).toBe(2);
    expect(await redis.xlen(`${stream}:dead`)).toBe(1);
  });

  it("清理只删过期的已送达事件", async () => {
    await publish(randomUUID());
    await relay();
    await publish(randomUUID());
    await purgeEvents(db, new Date(Date.now() + 8 * 86_400_000));
    const rows = await db.select().from(outbox);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.deliveredAt).toBeNull();
  });
});
