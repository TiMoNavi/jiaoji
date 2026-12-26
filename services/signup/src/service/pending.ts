import type { Db } from "@jiaoji/db";
import type { EventGate } from "@jiaoji/schema";
import { and, eq } from "drizzle-orm";
import { eventMembers } from "../db";
import { announce, ended, gate, lockEvent } from "./access";
import { activeCount, applicationOrder } from "./members";
import { applicationVersion, registrationComplete } from "./registration";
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

async function eligibleApplications(runtime: SignupRuntime, event: EventGate) {
  const eligible = new Map<string, string>();
  const free = await freeSeats(runtime.db, event);
  if (!free) return eligible;
  const applicants = await waiting(runtime.db, event.id);
  // 大场次分组核对，只取是否答完。缺答者留在原位置，不消耗名额。
  const batchSize = 8;
  for (let i = 0; i < applicants.length && eligible.size < free; i += batchSize) {
    const batch = applicants.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map(({ userId }) => registrationComplete(runtime, event.id, userId)),
    );
    batch.forEach(({ userId, version }, index) => {
      if (results[index]) eligible.set(userId, version);
    });
  }
  return eligible;
}

async function openEvent(runtime: SignupRuntime, eventId: string) {
  const event = await gate(runtime, eventId);
  if (
    event?.status !== "published" ||
    event.join_policy !== "open" ||
    ended(event, runtime.clock())
  ) {
    return null;
  }
  return event;
}

/** 报名改为直接加入时，在活动锁内重新核对待审顺序和名额，仅放行通过核验的原申请。 */
export async function admitPending(runtime: SignupRuntime, eventId: string) {
  const { clock, db } = runtime;
  const initial = await openEvent(runtime, eventId);
  if (!initial) return;
  const eligible = await eligibleApplications(runtime, initial);
  if (!eligible.size) return;
  // 分组核验耗时较长，期间可能切回审批、修改名额或提前结束。
  const event = await openEvent(runtime, eventId);
  if (!event) return;
  await db.transaction(async (tx) => {
    await lockEvent(tx, event.id);
    const now = clock();
    if (ended(event, now)) return;
    const free = await freeSeats(tx, event);
    const ready = (await waiting(tx, event.id)).filter(
      ({ userId, version }) => eligible.get(userId) === version,
    );
    for (const { userId } of ready.slice(0, free)) {
      await tx
        .update(eventMembers)
        .set({ state: "active", joinedAt: now, duties: [] })
        .where(and(eq(eventMembers.eventId, event.id), eq(eventMembers.userId, userId)));
      await announce(tx, event.id, userId, "active");
    }
  });
}
