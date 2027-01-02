import { lockEvent, outbox, type Db } from "@jiaoji/db";
import { outboxMessage } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { eventMembers } from "../db";
import { replenish } from "./queue";
import { checkHosts } from "./registration";
import type { SignupRuntime } from "./runtime";
import type { Transaction } from "./types";

const participant = (userId: string) =>
  and(eq(eventMembers.userId, userId), ne(eventMembers.role, "organizer"));

async function removeMemberships(db: Pick<Db, "delete" | "insert">, userId: string) {
  const affected = await db
    .delete(eventMembers)
    .where(participant(userId))
    .returning({ event_id: eventMembers.eventId, state: eventMembers.state });
  const changes = affected.map(({ event_id }) =>
    outboxMessage("event.duties.changed", event_id, { event_id }),
  );
  if (changes.length) await db.insert(outbox).values(changes);
  return affected;
}

/** 账号注销时只删参加别人的活动记录。 */
export async function eraseSignups(db: Pick<Db, "delete" | "insert">, userId: string) {
  await removeMemberships(db, userId);
}

async function resetFounder(tx: Transaction, userId: string) {
  await tx
    .update(eventMembers)
    .set({ admissionId: sql`gen_random_uuid()` })
    .where(and(eq(eventMembers.userId, userId), eq(eventMembers.role, "organizer")));
}

export async function invalidateActivityAdmissions(tx: Transaction, userId: string) {
  await eraseSignups(tx, userId);
  await resetFounder(tx, userId);
}

// 两个独立消费组都可能先收到注销。按固定场次顺序取锁，只有真正删掉在场记录的一方递补。
export async function eraseParticipant(
  runtime: SignupRuntime,
  tx: Transaction,
  userId: string,
  resetActivities = false,
) {
  const events = await tx
    .select({ id: eventMembers.eventId })
    .from(eventMembers)
    .where(eq(eventMembers.userId, userId))
    .orderBy(asc(eventMembers.eventId));
  const locked = new Set(events.map(({ id }) => id));
  const hosts = await checkHosts(runtime, tx, [...locked]);
  for (const id of locked) await lockEvent(tx, id);
  const affected = await removeMemberships(tx, userId);
  for (const { event_id, state } of affected) {
    if (!locked.has(event_id)) throw new AppError("unavailable", "成员场次已变化，请重试");
    if (state !== "active" && state !== "waitlisted") continue;
    const event = await runtime.events.lockedGate(tx, event_id).catch((error: unknown) => {
      if (error instanceof AppError && error.code === "not_found") return;
      throw error;
    });
    if (event) await replenish(runtime, tx, event, hosts.get(event_id)!);
  }
  if (resetActivities) await resetFounder(tx, userId);
}
