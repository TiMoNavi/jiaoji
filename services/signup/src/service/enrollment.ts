import { outbox } from "@jiaoji/db";
import { outboxMessage, waitlistEnabled, type EventGate } from "@jiaoji/schema";
import { notifyDecisions } from "./decisions";
import type { SignupRuntime } from "./runtime";
import type { Transaction } from "./types";
import type { EventDuty, MemberState } from "@jiaoji/schema";
import { announce, assertAdmission, byCode } from "./access";
import { AppError } from "@jiaoji/server";
import { memberRow, notFound } from "./members";
import { fillWaitlist, freeSeats, full, replenish } from "./queue";
import { queueTime } from "./transitions";
import { checkHost, requireAnswers } from "./registration";
import { eventMembers } from "../db";
import { registrationState } from "@jiaoji/policy";
import { and, eq, sql } from "drizzle-orm";

// 名单直通保留原来的名额和普通暂停规则。名单核验、答题与认领已在这一事务中完成。
async function grant(
  tx: Transaction,
  userId: string,
  eventId: string,
  duties: EventDuty[],
  now: Date,
) {
  const member = await memberRow(tx, eventId, userId);
  if (member?.state === "removed") throw new AppError("forbidden", "主办方已经把你移出这场活动");
  if (member?.pendingDecision) throw new AppError("conflict", "主办方正在处理报名，请稍后重试");
  const existing = member?.state === "active" ? member.duties : [];
  const merged = [...new Set([...existing, ...duties])];
  const joinedAt = member?.state === "active" ? member.joinedAt : now;
  const admission = {
    state: "active",
    hasJoined: true,
    joinedAt,
    duties: merged,
    waitlistedAt: null,
  };
  await tx
    .insert(eventMembers)
    .values({ eventId, userId, ...admission, firstDecisionVersion: 1 })
    .onConflictDoUpdate({
      target: [eventMembers.eventId, eventMembers.userId],
      set: {
        ...admission,
        firstDecisionVersion: member?.state === "left" ? member.decisionRevision + 1 : undefined,
      },
    });
  if (member?.state === "pending") await notifyDecisions(tx, eventId, [userId], now);
  if (member?.state === "waitlisted")
    await notifyDecisions(tx, eventId, [userId], now, "waitlist_promoted");
  if (member?.state !== "active") await announce(tx, eventId, userId, "active");
  else if (merged.length > existing.length)
    await tx
      .insert(outbox)
      .values(outboxMessage("event.duties.changed", eventId, { event_id: eventId }));
}

export async function admit(
  runtime: SignupRuntime,
  userId: string,
  eventId: string,
  duties: EventDuty[],
  claim?: Transaction,
) {
  if (claim) {
    assertAdmission(await runtime.events.lockedGate(claim, eventId), runtime.clock());
    return grant(claim, userId, eventId, duties, runtime.clock());
  }
  const host = await checkHost(runtime, eventId);
  return runtime.db.transaction(async (tx) => {
    const event = await runtime.events.lockedGate(tx, eventId);
    const member = await memberRow(tx, eventId, userId);
    if (member?.state === "removed") throw new AppError("forbidden", "主办方已经把你移出这场活动");
    assertAdmission(event, runtime.clock());
    if (member?.state !== "active") {
      await requireAnswers(runtime, tx, eventId, userId);
      await host(tx);
    }
    await grant(tx, userId, eventId, duties, runtime.clock());
  });
}

function assertRegistration(event: EventGate, now: Date) {
  assertAdmission(event, now);
  if (event.join_policy === "roster")
    throw new AppError("forbidden", "这场活动仅限名单上的人加入，请先完成名单核验");
  const registration = registrationState(event, now);
  if (registration === "paused") throw new AppError("conflict", "主办方暂时停止了报名");
  if (registration === "closed") throw new AppError("conflict", "报名已经截止");
}

async function signupState(tx: Transaction, event: EventGate, now: Date): Promise<MemberState> {
  const available = await freeSeats(tx, event, now);
  if (!available && !waitlistEnabled(event)) throw full();
  if (event.join_policy === "approval") return "pending";
  return available ? "active" : "waitlisted";
}

export async function join(
  runtime: SignupRuntime,
  userId: string,
  code: string,
): Promise<{ state: MemberState }> {
  const { db, clock } = runtime;
  const { id } = await byCode(runtime, code);
  const prior = await memberRow(db, id, userId);
  const host = prior && prior.state !== "left" ? null : await checkHost(runtime, id);
  return db.transaction(async (tx) => {
    const event = await runtime.events.lockedGate(tx, id, code);
    if (event.status !== "published") throw new AppError("not_found", "邀请码无效");
    const member = await memberRow(tx, event.id, userId);
    if (member?.state === "removed") {
      throw new AppError("forbidden", "主办方已经把你移出这场活动");
    }
    if (member && member.state !== "left") return { state: member.state as MemberState };
    assertRegistration(event, clock());
    if (!host) throw new AppError("conflict", "报名状态已变化，请刷新后重试");
    await host(tx);
    await fillWaitlist(runtime, tx, event);
    const state = await signupState(tx, event, clock());
    await requireAnswers(runtime, tx, event.id, userId);
    const now = clock();
    assertRegistration(event, now);
    await writeApplication(tx, event.id, userId, state, now);
    return { state };
  });
}

async function writeApplication(
  tx: Transaction,
  eventId: string,
  userId: string,
  state: MemberState,
  now: Date,
) {
  const joinedAt = state === "active" ? now : null;
  const waitlistedAt = state === "waitlisted" ? queueTime(eventId, [userId]) : null;
  // 在场次锁内取时，重新申请排到队尾。
  const createdAt = sql`clock_timestamp()`;
  await tx
    .insert(eventMembers)
    .values({
      eventId,
      userId,
      state,
      hasJoined: state === "active",
      joinedAt,
      createdAt,
      waitlistedAt,
      firstDecisionVersion: 1,
    })
    .onConflictDoUpdate({
      target: [eventMembers.eventId, eventMembers.userId],
      set: {
        state,
        // D101：重新排队不抹掉曾经入场的记录，撤回或被拒后仍要据此核对补正资格。
        joinedAt: joinedAt ?? undefined,
        hasJoined: state === "active" ? true : undefined,
        createdAt: sql`excluded.created_at`,
        firstDecisionVersion: sql`${eventMembers.decisionRevision} + 1`,
        waitlistedAt: sql`excluded.waitlisted_at`,
        pendingDecision: null,
        duties: [],
      },
    });
  await announce(tx, eventId, userId, state);
}

export async function leave(runtime: SignupRuntime, userId: string, eventId: string) {
  const { db } = runtime;
  const host = await checkHost(runtime, eventId);
  await db.transaction(async (tx) => {
    const event = await runtime.events.lockedGate(tx, eventId);
    if (event.status !== "published") throw notFound();
    const member = await memberRow(tx, eventId, userId);
    if (!member) throw notFound();
    if (member.role === "organizer") throw new AppError("conflict", "主办方不能退出自己的活动");
    if (member.state === "left" || member.state === "removed") return;
    await tx
      .update(eventMembers)
      .set({
        state: "left",
        hasJoined: member.state === "active" || member.hasJoined,
        duties: [],
        admissionId: sql`gen_random_uuid()`,
        waitlistedAt: null,
        pendingDecision: null,
      })
      .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)));
    await announce(tx, eventId, userId, "left");
    if (member.state === "active" || member.state === "waitlisted")
      await replenish(runtime, tx, event, host);
  });
}
