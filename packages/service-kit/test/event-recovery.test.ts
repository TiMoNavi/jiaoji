/** 虚构的独立流，复现消费者掉组和注销处理长时间中断。 */
import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { outboxMessage } from "@jiaoji/schema";
import { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createConsumer, type EventHandlers } from "../src";

const url = process.env.TEST_REDIS_URL;
let testDb: Awaited<ReturnType<typeof createTestDb>>;
let redis: Redis;
const deleted = () => {
  const id = randomUUID();
  return outboxMessage("event.deleted", id, { event_id: id });
};
const account = () => {
  const id = randomUUID();
  return outboxMessage("account.deletion_requested", id, {
    user_id: id,
    requested_at: "2027-03-17T10:00:00Z",
  });
};
const ordinary = () => {
  const id = randomUUID();
  return outboxMessage("profile.published", id, { user_id: id, scope: "global", pub_no: 1 });
};
type Message = ReturnType<typeof account | typeof deleted | typeof ordinary>;

async function lane(handlers: EventHandlers, batch = 20) {
  const stream = `test:recovery:${randomUUID()}`;
  const name = `consumer-${randomUUID()}`;
  const db = testDb.db as unknown as Db;
  const consumer = () =>
    createConsumer({
      db,
      redis,
      stream,
      name,
      handlers,
      batch,
      retryAfterMs: 0,
      instance: randomUUID(),
    });
  const worker = consumer();
  await worker.ensureGroup();
  await redis.expire(stream, 600);
  const send = ({ topic, key, payload }: Message, id = randomUUID()) =>
    redis.xadd(
      stream,
      "*",
      "id",
      id,
      "topic",
      topic,
      "key",
      key,
      "payload",
      JSON.stringify(payload),
    );
  const pending = async () => (await redis.xpending(stream, name))[0];
  return { name, stream, worker, consumer, send, pending };
}

async function groupLoss() {
  const receive = vi.fn(async () => {});
  const { stream, name, worker, send, pending } = await lane({ "event.deleted": receive });
  await send(deleted());
  expect(await worker.poll()).toBe(1);
  await redis.xgroup("DESTROY", stream, name);
  await send(deleted());
  await expect(worker.poll()).rejects.toThrow(/NOGROUP/);
  expect(await worker.poll()).toBe(2);
  expect(await worker.poll()).toBe(0);
  expect(receive).toHaveBeenCalledTimes(2);
  expect(await pending()).toBe(0);
}

async function retryCleanup() {
  let online = false;
  const clean = vi.fn(async () => {
    if (!online) throw new Error("等待模拟依赖");
  });
  const { worker, stream, consumer, send, pending } = await lane({
    "account.deletion_requested": clean,
    "event.deleted": clean,
  });
  const member = account();
  const id = randomUUID();
  await send(member, id);
  await send(deleted());
  for (let attempt = 0; attempt < 7; attempt++) await worker.poll();
  expect(await pending()).toBe(2);
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("等待模拟依赖");
  expect(await redis.xlen(`${stream}:dead`)).toBe(0);
  online = true;
  const restarted = consumer();
  await restarted.ensureGroup();
  await send(member, id);
  await restarted.poll();
  expect(clean).toHaveBeenCalledTimes(16);
  expect(await pending()).toBe(0);
}

async function fairRecovery() {
  let online = false;
  const handled = vi.fn(async () => {
    if (!online) throw new Error("等待模拟依赖");
  });
  const active = vi.fn(async () => {});
  const { worker, send, pending } = await lane(
    {
      "event.deleted": async () => {
        throw new Error("模拟长期不可用");
      },
      "account.deletion_requested": handled,
      "profile.published": active,
    },
    1,
  );
  await send(deleted());
  await send(account());
  await send(ordinary());
  await worker.poll();
  await worker.poll();
  online = true;
  await worker.poll();
  await worker.poll();
  expect(handled).toHaveBeenCalledTimes(2);
  expect(active).toHaveBeenCalledOnce();
  expect(await pending()).toBe(1);
}

async function invalidCleanup() {
  const clean = vi.fn(async () => {});
  const { stream, worker, pending } = await lane({ "event.deleted": clean });
  await redis.xadd(
    stream,
    "*",
    "id",
    randomUUID(),
    "topic",
    "event.deleted",
    "key",
    "invalid",
    "payload",
    "{}",
  );
  for (let attempt = 0; attempt < 7; attempt++) await worker.poll();
  expect(clean).not.toHaveBeenCalled();
  expect(await pending()).toBe(0);
  expect(await redis.xlen(`${stream}:dead`)).toBe(1);
}

async function ordinaryLimit() {
  const blocked = vi.fn(async () => {
    throw new Error("普通事件失败");
  });
  const { worker, send, pending, stream } = await lane({ "profile.published": blocked });
  await send(ordinary());
  for (let attempt = 0; attempt < 7; attempt++) await worker.poll();
  expect(blocked).toHaveBeenCalledTimes(5);
  expect(await pending()).toBe(0);
  expect(await redis.xlen(`${stream}:dead`)).toBe(1);
}

describe.skipIf(!url)("领域事件清理恢复", () => {
  beforeAll(async () => {
    testDb = await createTestDb();
    redis = new Redis(url!, {
      connectTimeout: 5_000,
      commandTimeout: 5_000,
      maxRetriesPerRequest: 1,
    });
  }, 60_000);
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    redis?.disconnect();
    await testDb?.pg.close();
  });
  it("运行中丢组时下轮重建，从保留的第一条重读且不重做已提交事件", groupLoss);
  it("注销和删场连续失败超过五次，依赖恢复后可由另一实例接续并去重", retryCleanup);
  it("首条清理持续失败不能挡住其他待办和新增事件", fairRecovery);
  it("无法校验的删场消息不执行清理，也不无限占用队列", invalidCleanup);
  it("普通事件默认失败五次后保留死信并停止重试", ordinaryLimit);
});
