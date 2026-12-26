import { randomUUID } from "node:crypto";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { outboxMessage, type NotificationRequest } from "@jiaoji/schema";
import { relayOutbox } from "@jiaoji/service-kit";
import { eq } from "drizzle-orm";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createNotifyConsumer } from "../src/consume";
import { createNotifyService } from "../src/service";
import { serviceFixture } from "./app";
import { fixture } from "./fixture";

const url = process.env.TEST_REDIS_URL;
let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let redis: Redis;

function lane() {
  const room = fixture(db);
  const stream = "test:notify:" + randomUUID();
  const relay = () => relayOutbox({ db, redis, source: "fixture", stream });
  const consumer = async () => {
    const next = createNotifyConsumer(db, redis, room.sources, {
      stream,
      instance: randomUUID(),
      retryAfterMs: 0,
    });
    await next.ensureGroup();
    await redis.expire(stream, 600);
    return next;
  };
  async function send(payload: NotificationRequest = room.request) {
    const [row] = await db
      .insert(outbox)
      .values(outboxMessage("notification.requested", payload.event_id, payload))
      .returning({ id: outbox.id });
    expect(await relay()).toBe(1);
    await redis.expire(stream, 600);
    return async () => {
      await db.update(outbox).set({ deliveredAt: null }).where(eq(outbox.id, row!.id));
      expect(await relay()).toBe(1);
    };
  }
  const pending = async () => {
    const status = (await redis.xpending(stream, "notify-inbox")) as [number, ...unknown[]];
    return status[0];
  };
  return { ...room, stream, consumer, send, pending };
}

async function recoverUnacknowledged() {
  const { send, stream, consumer, pending, service, first, second, event, sources } = lane();
  // 消息先入流，再启动消费组。第一台收到消息后失联，没有确认。
  const replay = await send();
  await consumer();
  await redis.xreadgroup("GROUP", "notify-inbox", "offline", "COUNT", 1, "STREAMS", stream, ">");
  expect(await pending()).toBe(1);
  const recovered = await consumer();
  expect(await recovered.poll()).toBe(1);
  expect(await pending()).toBe(0);
  expect((await service.page(first, event)).items).toHaveLength(0);
  const restarted = createNotifyService(db, sources);
  expect(await restarted.flush()).toBe(1);
  const [item] = (await restarted.page(first, event)).items;
  await restarted.read(first, event, item!.id);
  await replay();
  expect(await recovered.poll()).toBe(1);
  expect(await restarted.flush()).toBe(0);
  const own = await restarted.page(first, event);
  expect(own.items).toHaveLength(1);
  expect(own.items[0]!.id).toBe(item!.id);
  expect(own.unread_count).toBe(0);
  const { app } = serviceFixture(db, first, event, (_provider, input) =>
    Response.json({ available: input.user_id === first && input.event_id === event }),
  );
  const opened = await app.request(
    "/api/events/" + event + "/notifications/" + item!.id + "/open",
    { headers: { Cookie: "session=fictional" } },
  );
  expect(await opened.json()).toMatchObject({
    status: "available",
    target: { event_id: event, kind: "team_request" },
  });
  expect((await restarted.page(second, event)).unread_count).toBe(1);
}

async function resumeDelivery() {
  const { send, consumer, service, sources, event, first, second, members, time, pending } = lane();
  const original = sources.identity.cards;
  sources.identity.cards = async () => {
    throw Error("用户服务短暂离线");
  };
  const firstWorker = await consumer();
  const replay = await send();
  await firstWorker.poll();
  expect(await pending()).toBe(0);
  await service.flush();
  expect((await service.page(first, event)).unread_count).toBe(0);
  members.set(second, "removed");
  sources.identity.cards = original;
  time.now += 60_000;
  const secondWorker = await consumer();
  const restarted = createNotifyService(db, sources);
  await restarted.flush();
  members.set(second, "active");
  await replay();
  await secondWorker.poll();
  expect(await restarted.flush()).toBe(0);
  expect((await restarted.page(first, event)).unread_count).toBe(1);
  expect((await restarted.page(second, event)).unread_count).toBe(0);
}

async function duplicateBusinessVersion() {
  const { consumer, send, service, first, event, request } = lane();
  const worker = await consumer();
  await send();
  await send();
  await send({ ...request, version: 2 });
  expect(await worker.poll()).toBe(3);
  expect(await worker.poll()).toBe(0);
  for (let i = 0; i < 3; i++) await service.flush();
  expect((await service.page(first, event)).unread_count).toBe(2);
}

describe.skipIf(!url)("真实 Redis Streams 站内通知", () => {
  beforeAll(async () => {
    database = await createTestDb();
    db = database.db as unknown as Db;
    redis = new Redis(url!, {
      connectTimeout: 5000,
      commandTimeout: 5000,
      maxRetriesPerRequest: 1,
    });
    expect(await redis.ping()).toBe("PONG");
  }, 60_000);
  afterAll(async () => {
    redis?.disconnect();
    await database?.pg.close();
  });
  it("认领失联消费者的未确认消息，消费与投递分别重启，重放不覆盖已读", recoverUnacknowledged);
  it("依赖恢复时先重新查收件人，重放旧消息不会补给已经被移出的人", resumeDelivery);
  it("同一业务版本多次发出只保留一次，下一轮仍然收到", duplicateBusinessVersion);
});
