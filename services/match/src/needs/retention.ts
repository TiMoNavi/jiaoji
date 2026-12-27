import type { Db } from "@jiaoji/db";
import { createConsumer, onShutdown, runLoop } from "@jiaoji/service-kit";
import { eq, sql } from "drizzle-orm";
import { Redis } from "ioredis";
import { needs, needTotals } from "../db";
import { eventEnd, lockOwner, protectNeeds, retentionPeriod, type NeedSources } from "./access";

/** 在消费事务中确认身份；重复投递或注销撤回不会删除其他人的需要。 */
export async function eraseAccountNeeds(
  tx: Pick<Db, "execute" | "delete">,
  identity: NeedSources["identity"],
  userId: string,
) {
  await lockOwner(tx, userId);
  const { deleting } = await identity.isDeleting({ user_id: userId });
  if (deleting === true) await clearOwnerNeeds(tx, userId);
}

export async function clearOwnerNeeds(tx: Pick<Db, "delete">, userId: string) {
  await tx.delete(needs).where(eq(needs.userId, userId));
}

export async function removeEventNeeds(tx: Pick<Db, "delete">, eventId: string) {
  await tx.delete(needs).where(eq(needs.eventId, eventId));
  await tx.delete(needTotals).where(eq(needTotals.eventId, eventId));
}

export async function anonymizeNeeds(tx: Pick<Db, "delete" | "insert">, eventId: string) {
  // 只按本事务实际移除的记录累计，多实例同时清理也不会重计。
  const rows = await tx.delete(needs).where(eq(needs.eventId, eventId)).returning({ id: needs.id });
  if (rows.length)
    await tx
      .insert(needTotals)
      .values({ eventId, total: rows.length })
      .onConflictDoUpdate({
        target: needTotals.eventId,
        set: { total: sql`${needTotals.total}+${rows.length}` },
      });
  return rows.length;
}

export async function purgeExpiredNeeds(
  db: Db,
  sources: NeedSources,
  clock: () => Date = () => new Date(),
) {
  return protectNeeds(async () => {
    const events = await db.selectDistinct({ id: needs.eventId }).from(needs);
    let removed = 0;
    for (let start = 0; start < events.length; start += 100) {
      const batch = events.slice(start, start + 100).map(({ id }) => id);
      const gates = await sources.events.gates({ event_ids: batch });
      for (const gate of gates.events) {
        if (
          gate.status === "published" &&
          batch.includes(gate.id) &&
          +clock() >= eventEnd(gate) + retentionPeriod
        )
          removed += await db.transaction((tx) => anonymizeNeeds(tx, gate.id));
      }
    }
    return removed;
  });
}

export function createNeedsEraser(db: Db, sources: NeedSources, redis: Redis) {
  return createConsumer({
    db,
    redis,
    name: "match-needs",
    handlers: {
      "account.deletion_requested": ({ payload }, tx) =>
        eraseAccountNeeds(tx, sources.identity, payload.user_id),
      "event.deleted": async ({ payload }, tx) => {
        const id = payload.event_id;
        const { events } = await sources.events.gates({ event_ids: [id] });
        if (events.length !== 0) return;
        await removeEventNeeds(tx, id);
      },
    },
  });
}

export async function startNeedsCleanup(db: Db, sources: NeedSources, redisUrl: string) {
  const redis = new Redis(redisUrl);
  const consumer = createNeedsEraser(db, sources, redis);
  await consumer.ensureGroup();
  onShutdown(runLoop("清理注销账号的本场需要", () => consumer.poll(), 2_000));
  onShutdown(runLoop("清理到期的本场需要", () => purgeExpiredNeeds(db, sources), 60 * 60 * 1000));
  onShutdown(() => redis.quit());
}
