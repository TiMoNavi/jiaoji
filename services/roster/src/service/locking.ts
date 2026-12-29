import { sql } from "drizzle-orm";
import type { RosterRuntime } from "./runtime";
import type { Transaction } from "./types";

/** 读写名单、改题、补正和报名共用同一场次锁。 */
export function rosterTransaction<T>(
  runtime: Pick<RosterRuntime, "db">,
  eventId: string,
  action: (tx: Transaction) => Promise<T>,
) {
  return runtime.db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${eventId.toLowerCase()}))`);
    return action(tx);
  });
}

/** 相同用户的认领、预填读取和确认排队，入场或回滚后再返回预填。跨实例由场次事务锁保护。 */
export async function queueClaim<T>(
  runtime: RosterRuntime,
  eventId: string,
  userId: string,
  action: () => Promise<T>,
) {
  const key = eventId.toLowerCase() + ":" + userId.toLowerCase();
  const { claims } = runtime;
  const previous = claims.get(key) ?? Promise.resolve();
  const current = previous.then(action);
  const done = current.then(
    () => undefined,
    () => undefined,
  );
  claims.set(key, done);
  try {
    return await current;
  } finally {
    if (claims.get(key) === done) claims.delete(key);
  }
}
