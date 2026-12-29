import { notifyDecisions } from "./decisions";
import { outbox, type Db } from "@jiaoji/db";
import { outboxMessage, type EventGate } from "@jiaoji/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import { eventMembers } from "../db";
import { ended, gate } from "./access";
import { activeCount, applicationOrder } from "./members";
import { checkHost, verified } from "./registration";
import type { SignupRuntime } from "./runtime";
import type { Transaction } from "./types";

function waiting(source: Db | Transaction, eventId: string) {
  return source
    .select({
      userId: eventMembers.userId,
      admissionId: eventMembers.admissionId,
    })
    .from(eventMembers)
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.state, "pending")))
    .orderBy(...applicationOrder);
}

async function freeSeats(source: Db | Transaction, event: EventGate) {
  if (event.capacity === null) return Infinity;
  return Math.max(0, event.capacity - (await activeCount(source, event.id)));
}

function openEvent(runtime: SignupRuntime, event: EventGate | undefined) {
  if (
    event?.status !== "published" ||
    event.join_policy !== "open" ||
    event.admissions_closed ||
    ended(event, runtime.clock())
  ) {
    return null;
  }
  return event;
}

async function admitBatch(tx: Transaction, eventId: string, userIds: string[], now: Date) {
  if (!userIds.length) return;
  const rows = await tx
    .update(eventMembers)
    .set({ state: "active", joinedAt: now, duties: [], admissionId: sql`gen_random_uuid()` })
    .where(
      and(
        eq(eventMembers.eventId, eventId),
        eq(eventMembers.state, "pending"),
        inArray(eventMembers.userId, userIds),
      ),
    )
    .returning({ userId: eventMembers.userId });
  await notifyDecisions(
    tx,
    eventId,
    rows.map(({ userId }) => userId),
    now,
  );
  if (rows.length)
    await tx.insert(outbox).values(
      rows.map(({ userId }) =>
        outboxMessage("event.member.changed", eventId, {
          event_id: eventId,
          user_id: userId,
          state: "active",
        }),
      ),
    );
}

/** 只放行仍然是同一次申请的人。名额、顺序、题版和活动均须在执行时依然有效。 */
export async function admitPending(runtime: SignupRuntime, eventId: string) {
  const { clock, db } = runtime;
  const initial = openEvent(runtime, await gate(runtime, eventId));
  if (!initial || !(await freeSeats(db, initial))) return;
  const before = await waiting(db, eventId);
  if (!before.length) return;
  const ids = new Set(before.map((row) => row.admissionId));
  const host = await checkHost(runtime, eventId);
  await db.transaction(async (tx) => {
    const event = openEvent(runtime, await runtime.events.lockedGate(tx, eventId));
    if (!event) return;
    const free = await freeSeats(tx, event);
    if (!free) return;
    const applicants = (await waiting(tx, eventId))
      .filter((row) => ids.has(row.admissionId))
      .map((row) => row.userId);
    const eligible = await verified(runtime, tx, eventId, applicants);
    if (!eligible.size) return;
    await host(tx);
    const now = clock();
    if (ended(event, now)) return;
    await admitBatch(tx, eventId, applicants.filter((id) => eligible.has(id)).slice(0, free), now);
  });
}
