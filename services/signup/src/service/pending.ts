import { notifyDecisions } from "./decisions";
import { outbox, type Db } from "@jiaoji/db";
import { outboxMessage, type EventGate } from "@jiaoji/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import { eventMembers } from "../db";
import { ended, gate, lockEvent } from "./access";
import { activeCount, applicationOrder } from "./members";
import { applicationVersion, reviewed } from "./registration";
import type { SignupRuntime } from "./runtime";
import type { Transaction } from "./types";

function waiting(source: Db | Transaction, eventId: string) {
  return source
    .select({
      userId: eventMembers.userId,
      version: applicationVersion,
    })
    .from(eventMembers)
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.state, "pending")))
    .orderBy(...applicationOrder);
}

async function freeSeats(source: Db | Transaction, event: EventGate) {
  if (event.capacity === null) return Infinity;
  return Math.max(0, event.capacity - (await activeCount(source, event.id)));
}

async function openEvent(runtime: SignupRuntime, eventId: string) {
  const event = await gate(runtime, eventId);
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
  const initial = await openEvent(runtime, eventId);
  if (!initial || !(await freeSeats(db, initial))) return;
  const applicants = await waiting(db, initial.id);
  if (!applicants.length) return;
  const users = applicants.map(({ userId }) => userId);
  const versions = new Map(applicants.map(({ userId, version }) => [userId, version]));
  return reviewed(runtime, eventId, users, async ({ eligible, guard }) => {
    if (!eligible.size) return;
    const event = await openEvent(runtime, eventId);
    if (!event) return;
    await db.transaction(async (tx) => {
      await lockEvent(tx, event.id);
      guard();
      const now = clock();
      if (ended(event, now)) return;
      const free = await freeSeats(tx, event);
      const ready = (await waiting(tx, event.id)).filter(
        ({ userId, version }) => eligible.has(userId) && versions.get(userId) === version,
      );
      await admitBatch(
        tx,
        event.id,
        ready.slice(0, free).map((row) => row.userId),
        now,
      );
      guard();
    });
  });
}
