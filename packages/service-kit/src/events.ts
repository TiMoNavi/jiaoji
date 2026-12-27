/**
 * 领域事件的投递与消费（13 第 5.4 节）。
 *
 * 业务代码在自己的事务里写 outbox；投递器把它发到 Redis Streams；每个消费者是一个
 * 消费组。至少送达一次：消费者用 processed_events 去重，处理函数和去重记录在同一个
 * 事务里，失败就整体回滚、稍后重试。处理函数里对数据库以外的操作要自己保证幂等。
 */
import { outbox, processedEvents, type Db } from "@jiaoji/db";
import { DOMAIN_EVENTS, type DomainEventPayload, type DomainEventTopic } from "@jiaoji/schema";
import { asc, inArray, isNull, lt } from "drizzle-orm";
import type { Redis } from "ioredis";

import { log } from "./runtime";

export const EVENT_STREAM = "jiaoji:events";

/** 事务内的数据库句柄 */
export type EventTx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export interface DomainEvent<T extends DomainEventTopic> {
  /** `<来源>:<outbox 编号>`，跨服务唯一 */
  id: string;
  topic: T;
  key: string;
  payload: DomainEventPayload<T>;
}

export type EventHandlers = {
  [T in DomainEventTopic]?: (event: DomainEvent<T>, tx: EventTx) => Promise<void>;
};

export interface RelayOptions {
  db: Db;
  redis: Redis;
  /** 这份 outbox 属于谁；现在只有一份，叫 core */
  source: string;
  stream?: string;
  batch?: number;
  /** 流里大约保留多少条 */
  maxLength?: number;
}

/** 投递一批未送达的事件，返回投递条数。多个投递器同时运行不会抢同一行。 */
export async function relayOutbox(options: RelayOptions): Promise<number> {
  const { db, redis, source, stream = EVENT_STREAM, batch = 100, maxLength = 100_000 } = options;
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(outbox)
      .where(isNull(outbox.deliveredAt))
      .orderBy(asc(outbox.id))
      .limit(batch)
      .for("update", { skipLocked: true });
    if (rows.length === 0) return 0;
    for (const row of rows) {
      await redis.xadd(
        stream,
        "MAXLEN",
        "~",
        maxLength,
        "*",
        "id",
        `${source}:${row.id}`,
        "topic",
        row.topic,
        "key",
        row.key,
        "payload",
        JSON.stringify(row.payload),
      );
    }
    await tx
      .update(outbox)
      .set({ deliveredAt: new Date() })
      .where(
        inArray(
          outbox.id,
          rows.map((row) => row.id),
        ),
      );
    return rows.length;
  });
}

/** 删掉过期的已送达事件和去重记录。未送达的永远不删。 */
export async function purgeEvents(db: Db, now = new Date()): Promise<void> {
  const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
  await db.delete(outbox).where(lt(outbox.deliveredAt, daysAgo(7)));
  // 去重记录要比 outbox 和流里的事件活得久
  await db.delete(processedEvents).where(lt(processedEvents.processedAt, daysAgo(30)));
}

export interface ConsumerOptions {
  db: Db;
  redis: Redis;
  /** 消费组名，一般是服务名；改名等于从头重新消费 */
  name: string;
  handlers: EventHandlers;
  /** 同一消费组里的实例名 */
  instance?: string;
  stream?: string;
  batch?: number;
  /** 普通事件失败上限。已验明的注销和删场必须继续处理直到成功。 */
  maxAttempts?: number;
  /** 处理失败或实例崩溃后，过多久重试 */
  retryAfterMs?: number;
  onDeadLetter?: (entry: { consumer: string; id: string; error: string }) => void;
}

type Entry = [entryId: string, fields: string[] | null];

function consumerRuntime(options: ConsumerOptions) {
  const {
    db,
    redis,
    name,
    handlers,
    instance = `${process.pid}`,
    stream = EVENT_STREAM,
    batch = 50,
    maxAttempts = 5,
    retryAfterMs = 30_000,
    onDeadLetter = (entry) => console.error("事件进入死信", entry),
  } = options;
  const deadStream = `${stream}:dead`;
  return {
    db,
    redis,
    name,
    handlers,
    instance,
    stream,
    batch,
    maxAttempts,
    retryAfterMs,
    onDeadLetter,
    deadStream,
    claimCursor: "0-0",
  };
}

type ConsumerRuntime = ReturnType<typeof consumerRuntime>;

async function failedDelivery(
  runtime: ConsumerRuntime,
  entryId: string,
  fields: string[],
  data: Record<string, string>,
  validated: boolean,
  error: unknown,
) {
  const { redis, stream, name, maxAttempts, deadStream, onDeadLetter } = runtime;
  const pending = (await redis.xpending(stream, name, entryId, entryId, 1)) as [
    string,
    string,
    number,
    number,
  ][];
  const attempts = pending[0]?.[3] ?? 1;
  const { id, topic } = data;
  const cleanup = topic === "account.deletion_requested" || topic === "event.deleted";
  const message = cleanup
    ? "清理事件处理失败"
    : error instanceof Error
      ? error.message
      : String(error);
  console.error("事件处理失败", { consumer: name, id, attempts, message });
  // 依赖故障不能让清理任务转入死信。未通过契约校验的消息仍按原上限隔离。
  if (cleanup && validated && id) return;
  if (attempts >= maxAttempts) {
    await redis.xadd(deadStream, "*", ...fields, "consumer", name, "error", message);
    await redis.xack(stream, name, entryId);
    onDeadLetter({ consumer: name, id: id ?? entryId, error: message });
  }
}

async function handleEntry(runtime: ConsumerRuntime, [entryId, fields]: Entry) {
  const { db, redis, name, stream, handlers } = runtime;
  // 流被裁剪掉的条目只剩编号
  if (!fields) return redis.xack(stream, name, entryId);
  const data = fieldsToObject(fields);
  const topic = data.topic as DomainEventTopic;
  const handler = handlers[topic] as
    ((event: DomainEvent<DomainEventTopic>, tx: EventTx) => Promise<void>) | undefined;
  if (!handler) return redis.xack(stream, name, entryId);
  let validated = false;
  try {
    const event = {
      id: data.id!,
      topic,
      key: data.key!,
      payload: DOMAIN_EVENTS[topic].parse(JSON.parse(data.payload!)),
    } as DomainEvent<DomainEventTopic>;
    validated = true;
    await db.transaction(async (tx) => {
      const first = await tx
        .insert(processedEvents)
        .values({ consumer: name, eventId: event.id })
        .onConflictDoNothing()
        .returning({ eventId: processedEvents.eventId });
      if (first.length > 0) await handler(event, tx);
    });
    await redis.xack(stream, name, entryId);
  } catch (error) {
    await failedDelivery(runtime, entryId, fields, data, validated, error);
  }
}

async function nextEntries(runtime: ConsumerRuntime) {
  const { redis, stream, name, instance, retryAfterMs, batch } = runtime;
  const claimed = (await redis.xautoclaim(
    stream,
    name,
    instance,
    retryAfterMs,
    runtime.claimCursor,
    "COUNT",
    batch,
  )) as [string, Entry[]];
  // 从上一批之后继续，避免反复认领最早的失败任务而饿死后面的待办。
  runtime.claimCursor = claimed[0];
  const fresh = (await redis.xreadgroup(
    "GROUP",
    name,
    instance,
    "COUNT",
    batch,
    "STREAMS",
    stream,
    ">",
  )) as [string, Entry[]][] | null;
  return [...claimed[1], ...(fresh?.[0]?.[1] ?? [])];
}

export function createConsumer(options: ConsumerOptions) {
  const runtime = consumerRuntime(options);
  const { redis, name, stream } = runtime;
  let missingGroup = false;
  async function ensureGroup() {
    try {
      await redis.xgroup("CREATE", stream, name, "0", "MKSTREAM");
    } catch (error) {
      if (!(error instanceof Error && error.message.includes("BUSYGROUP"))) throw error;
    }
    missingGroup = false;
  }

  return {
    ensureGroup,
    /** 先重试超时未确认的，再读新事件；返回本次处理条数 */
    async poll(): Promise<number> {
      if (missingGroup) await ensureGroup();
      try {
        const entries = await nextEntries(runtime);
        for (const entry of entries) await handleEntry(runtime, entry);
        return entries.length;
      } catch (error) {
        if (!(error instanceof Error && /^NOGROUP(?:\s|$)/u.test(error.message))) throw error;
        // 本次报错由轮询器退避。下轮从保留的第一条重读，数据库事务按事件号去重。
        missingGroup = true;
        runtime.claimCursor = "0-0";
        throw new Error("NOGROUP 事件消费组丢失，下轮将自动重建");
      }
    },
  };
}

function fieldsToObject(fields: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i + 1 < fields.length; i += 2) out[fields[i]!] = fields[i + 1]!;
  return out;
}

/** 反复执行一个步骤；有活就连着干，没活歇一会儿，出错记录后继续。返回停止函数。 */
export function runLoop(label: string, step: () => Promise<number>, idleMs = 500) {
  let stopped = false;
  let wake = () => {};
  const done = (async () => {
    while (!stopped) {
      let wait = idleMs;
      try {
        if ((await step()) > 0) wait = 0;
      } catch (error) {
        log("error", `${label} 出错`, { error });
        wait = Math.max(idleMs, 5_000);
      }
      if (wait > 0 && !stopped) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, wait);
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
    }
  })();
  return async () => {
    stopped = true;
    wake();
    await done;
  };
}
