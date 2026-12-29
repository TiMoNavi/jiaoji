/** 只在临时内存库使用。用共享发件箱代替 Redis 传输，不改其他服务的投递进度。 */
import { outbox, processedEvents, type Db } from "@jiaoji/db";
import { deliverIntroduction } from "@jiaoji/contact/delivery";
import { createNotifyConsumer } from "@jiaoji/notify/consume";
import type { NotifySources } from "@jiaoji/notify/service";
import { DOMAIN_EVENTS, type DomainEventTopic } from "@jiaoji/schema";
import { and, asc, eq, inArray, notExists, sql } from "drizzle-orm";
import type { Redis } from "ioredis";

const topics: DomainEventTopic[] = [
  "notification.requested",
  "event.phase.changed",
  "event.deleted",
  "account.deletion_requested",
];

async function unread(db: Db, group: string, limit: number) {
  const done = db
    .select()
    .from(processedEvents)
    .where(
      and(
        eq(processedEvents.consumer, group),
        eq(processedEvents.eventId, sql`'local:' || ${outbox.id}::text`),
      ),
    );
  return db
    .select()
    .from(outbox)
    .where(and(inArray(outbox.topic, topics), notExists(done)))
    .orderBy(asc(outbox.id))
    .limit(limit);
}

function entry(row: typeof outbox.$inferSelect) {
  const id = "local:" + row.id;
  return [
    id,
    ["id", id, "topic", row.topic, "key", row.key, "payload", JSON.stringify(row.payload)],
  ];
}

export function localDelivery(
  db: Db,
  sources: NotifySources,
  flush: () => Promise<number>,
  ...review: Parameters<typeof deliverIntroduction>
) {
  const deleting = new Set<string>();
  const stream = {
    // 正式消费者在事务里写入去重记录。未提交的事件下轮自然重读。
    xautoclaim: async () => ["0-0", []],
    xack: async () => {},
    xpending: async () => [],
    async xreadgroup(_: string, group: string, _instance: string, _count: string, limit: number) {
      const rows = await unread(db, group, limit);
      // PGlite 只有一个连接，消费事务内不能再从身份服务开查询。
      deleting.clear();
      for (const row of rows) {
        if (row.topic !== "account.deletion_requested") continue;
        const { user_id } = DOMAIN_EVENTS[row.topic].parse(row.payload);
        if ((await sources.identity.isDeleting({ user_id })).deleting) deleting.add(user_id);
      }
      return [["local", rows.map(entry)]];
    },
  };
  const consumer = createNotifyConsumer(db, stream as unknown as Redis, {
    ...sources,
    identity: {
      cards: sources.identity.cards,
      isDeleting: async ({ user_id }) => ({ deleting: deleting.has(user_id) }),
    },
  });
  return async () => {
    await consumer.poll();
    return (await flush()) + (await deliverIntroduction(...review));
  };
}
