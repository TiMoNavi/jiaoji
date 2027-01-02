import { waitlistEnabled, type EventGate } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, asc, count, eq, inArray, isNull, isNotNull } from "drizzle-orm";
import type { Db } from "@jiaoji/db";
import { eventMembers } from "../db";
import { ended } from "./access";
import { activeCount, applicationOrder } from "./members";
import { verified, type HostCheck } from "./registration";
import { transition } from "./transitions";
import type { SignupRuntime } from "./runtime";
import type { Transaction } from "./types";

export const queueOrder = [asc(eventMembers.waitlistedAt), asc(eventMembers.userId)];

async function vacant(tx: Transaction, event: EventGate) {
  if (event.capacity === null) return Infinity;
  return Math.max(0, event.capacity - (await activeCount(tx, event.id)));
}

// 已经轮到、又在移出撤销期的人暂留席位。新报名、手动放回和审核均不能抢走。
export async function freeSeats(tx: Transaction, event: EventGate, now: Date) {
  const available = await vacant(tx, event);
  if (!available || !Number.isFinite(available) || !automatic(event, now)) return available;
  const [row] = await tx
    .select({ held: count() })
    .from(eventMembers)
    .where(
      and(
        eq(eventMembers.eventId, event.id),
        eq(eventMembers.state, "waitlisted"),
        isNotNull(eventMembers.pendingDecision),
      ),
    );
  return Math.max(0, available - (row?.held ?? 0));
}

export async function noticeMembers(tx: Transaction, eventId: string, includeApplicants: boolean) {
  const states = includeApplicants ? ["active", "pending", "waitlisted"] : ["active"];
  const rows = await tx
    .select({ id: eventMembers.userId })
    .from(eventMembers)
    .where(
      and(
        eq(eventMembers.eventId, eventId),
        eq(eventMembers.role, "member"),
        inArray(eventMembers.state, states),
      ),
    )
    .orderBy(asc(eventMembers.userId));
  return rows.map((row) => row.id);
}

export function waiting(
  source: Db | Transaction,
  eventId: string,
  state: "pending" | "waitlisted",
) {
  return source
    .select({
      userId: eventMembers.userId,
      admissionId: eventMembers.admissionId,
      decision: eventMembers.pendingDecision,
    })
    .from(eventMembers)
    .where(
      and(
        eq(eventMembers.eventId, eventId),
        eq(eventMembers.role, "member"),
        eq(eventMembers.state, state),
        state === "pending" ? isNull(eventMembers.pendingDecision) : undefined,
      ),
    )
    .orderBy(...(state === "pending" ? applicationOrder : queueOrder));
}

function accepting(event: EventGate, now: Date) {
  return (
    event.status === "published" &&
    !event.admissions_closed &&
    !ended(event, now) &&
    event.join_policy !== "roster"
  );
}

function automatic(event: EventGate, now: Date) {
  return (
    accepting(event, now) &&
    !event.untimed &&
    (!event.starts_at || Date.parse(event.starts_at) > now.getTime())
  );
}

export const full = () => new AppError("conflict", "名额已满");

export async function admitApplicants(
  tx: Transaction,
  event: EventGate,
  ids: string[],
  now: Date,
  strict: boolean,
) {
  if (!ids.length) return;
  const free = await freeSeats(tx, event, now);
  if (strict && ids.length > free && !waitlistEnabled(event)) throw full();
  const eventId = event.id;
  await transition(tx, { eventId, ids: ids.slice(0, free), state: "active", now });
  if (waitlistEnabled(event))
    await transition(tx, { eventId, ids: ids.slice(free), state: "waitlisted", now });
}

async function eligible(runtime: SignupRuntime, tx: Transaction, eventId: string, ids: string[]) {
  if (!ids.length) return [];
  const allowed = await verified(runtime, tx, eventId, ids);
  return ids.filter((id) => allowed.has(id));
}

// 关闭新候补不清空已经排队的人。取消上限相当于空出足够名额。
export async function promotable(runtime: SignupRuntime, tx: Transaction, event: EventGate) {
  if (!automatic(event, runtime.clock())) return [];
  const eventId = event.id;
  const rows = await waiting(tx, eventId, "waitlisted");
  if (!rows.length) return [];
  const free = await vacant(tx, event);
  if (!free) return [];
  const ready = rows.filter((row) => !row.decision).map((row) => row.userId);
  const allowed = await verified(runtime, tx, eventId, ready);
  return rows
    .filter((row) => row.decision || allowed.has(row.userId))
    .slice(0, free)
    .filter((row) => !row.decision)
    .map((row) => row.userId);
}

export async function promoteWaiting(runtime: SignupRuntime, tx: Transaction, event: EventGate) {
  const ids = await promotable(runtime, tx, event);
  const now = runtime.clock();
  if (!ids.length || !automatic(event, now)) return;
  await transition(tx, { eventId: event.id, ids, state: "active", now, promoted: true });
}

// 答卷入口已在锁外核实创建者。只重查原候补队列，不能顺带放行待审核的申请。
export async function recheckAfterAnswers(
  runtime: SignupRuntime,
  tx: Transaction,
  eventId: string,
) {
  const event = await runtime.events.lockedGate(tx, eventId);
  await promoteWaiting(runtime, tx, event);
}

export async function canPromote(tx: Transaction, event: EventGate, now: Date) {
  return automatic(event, now) && (await vacant(tx, event)) > 0;
}

// 创建者已注销时允许退出、移出和撤销，但不能把名额转给别人。
export async function replenish(
  runtime: SignupRuntime,
  tx: Transaction,
  event: EventGate,
  host: HostCheck,
) {
  if (!automatic(event, runtime.clock())) return;
  const [candidate] = await tx
    .select({ id: eventMembers.userId })
    .from(eventMembers)
    .where(
      and(
        eq(eventMembers.eventId, event.id),
        inArray(
          eventMembers.state,
          event.join_policy === "open" ? ["pending", "waitlisted"] : ["waitlisted"],
        ),
      ),
    )
    .limit(1);
  if (!candidate) return;
  try {
    await host(tx);
  } catch (error) {
    if (error instanceof AppError && error.code === "conflict") return;
    throw error;
  }
  await fillWaitlist(runtime, tx, event);
}

// 主办方切换为直接报名时，不把仍在撤销期内的申请漏在待审栏。
export async function fillAfterChange(
  runtime: SignupRuntime,
  tx: Transaction,
  event: EventGate,
  opening = false,
) {
  if (opening && event.join_policy === "open") {
    const [review] = await tx
      .select({ id: eventMembers.userId })
      .from(eventMembers)
      .where(
        and(
          eq(eventMembers.eventId, event.id),
          eq(eventMembers.state, "pending"),
          isNotNull(eventMembers.pendingDecision),
        ),
      )
      .limit(1);
    if (review) throw new AppError("conflict", "还有报名正在审核，请稍后再改报名设置");
  }
  await fillWaitlist(runtime, tx, event);
}

// 调用者已经按场次锁、活动行的顺序取锁。先处理已通过的候补，再处理改为开放后的原申请。
export async function fillWaitlist(
  runtime: SignupRuntime,
  tx: Transaction,
  event: EventGate,
  original?: Set<string>,
) {
  if (!accepting(event, runtime.clock())) return;
  await promoteWaiting(runtime, tx, event);
  if (event.join_policy !== "open") return;
  const rows = await waiting(tx, event.id, "pending");
  const pending = rows.filter((row) => !original || original.has(row.admissionId));
  const ids = await eligible(
    runtime,
    tx,
    event.id,
    pending.map((row) => row.userId),
  );
  const now = runtime.clock();
  if (accepting(event, now)) await admitApplicants(tx, event, ids, now, false);
}
