import type { SignupRuntime } from "./runtime";
import type { EventDuty, MemberState } from "@jiaoji/schema";
import { announce, assertSeat, byCode, ended, gate, lockEvent } from "./access";
import { AppError } from "@jiaoji/server";
import { activeCount, memberRow, notFound } from "./members";
import { eventMembers } from "../db";
import { registrationState } from "@jiaoji/policy";
import { and, asc, eq } from "drizzle-orm";

/** 主办方名单里核对上的人：直接入场。被移出过的仍然进不来 */
export async function admit(
  runtime: SignupRuntime,
  userId: string,
  eventId: string,
  duties: EventDuty[],
) {
  const { clock, db } = runtime;

  const event = await gate(runtime, eventId);
  if (!event || event.status !== "published") throw new AppError("not_found", "活动不存在");
  if (ended(event, clock())) throw new AppError("gone", "活动已经结束");
  await db.transaction(async (tx) => {
    await lockEvent(tx, eventId);
    const member = await memberRow(tx, eventId, userId);
    if (member?.state === "removed") {
      throw new AppError("forbidden", "主办方已经把你移出这场活动");
    }
    const merged = [...new Set([...(member?.duties ?? []), ...duties])] as EventDuty[];
    const joinedAt = member?.state === "active" ? member.joinedAt : clock();
    await tx
      .insert(eventMembers)
      .values({ eventId, userId, state: "active", joinedAt, duties: merged })
      .onConflictDoUpdate({
        target: [eventMembers.eventId, eventMembers.userId],
        set: { state: "active", joinedAt, duties: merged },
      });
    if (member?.state !== "active") await announce(tx, eventId, userId, "active");
  });
}

export async function join(
  runtime: SignupRuntime,
  userId: string,
  code: string,
): Promise<{ state: MemberState }> {
  const { db, clock } = runtime;

  const event = await byCode(runtime, code);
  return db.transaction(async (tx) => {
    await lockEvent(tx, event.id);
    const member = await memberRow(tx, event.id, userId);
    if (member?.state === "removed") {
      throw new AppError("forbidden", "主办方已经把你移出这场活动");
    }
    if (member && member.state !== "left") return { state: member.state as MemberState };
    if (ended(event, clock())) throw new AppError("gone", "活动已经结束");
    const registration = registrationState(event, clock());
    if (registration === "paused") throw new AppError("conflict", "主办方暂时停止了报名");
    if (registration === "closed") throw new AppError("conflict", "报名已经截止");
    await assertSeat(tx, event);
    const state: MemberState = event.join_policy === "approval" ? "pending" : "active";
    const joinedAt = state === "active" ? clock() : null;
    await tx
      .insert(eventMembers)
      .values({ eventId: event.id, userId, state, joinedAt })
      .onConflictDoUpdate({
        target: [eventMembers.eventId, eventMembers.userId],
        set: { state, joinedAt },
      });
    await announce(tx, event.id, userId, state);
    return { state };
  });
}

/** 报名方式改成直接加入后，把等审批的人按申请先后放进来，名额满了就停 */
export async function admitPending(runtime: SignupRuntime, eventId: string) {
  const { clock, db } = runtime;

  const event = await gate(runtime, eventId);
  if (!event || event.status !== "published" || event.join_policy !== "open") return;
  if (ended(event, clock())) return;
  await db.transaction(async (tx) => {
    await lockEvent(tx, eventId);
    const waiting = await tx
      .select({ userId: eventMembers.userId })
      .from(eventMembers)
      .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.state, "pending")))
      .orderBy(asc(eventMembers.createdAt));
    const free =
      event.capacity === null
        ? waiting.length
        : Math.max(0, event.capacity - (await activeCount(tx, eventId)));
    for (const { userId } of waiting.slice(0, free)) {
      await tx
        .update(eventMembers)
        .set({ state: "active", joinedAt: clock() })
        .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)));
      await announce(tx, eventId, userId, "active");
    }
  });
}

export async function leave(runtime: SignupRuntime, userId: string, eventId: string) {
  const { db } = runtime;

  await db.transaction(async (tx) => {
    const member = await memberRow(tx, eventId, userId);
    if (!member) throw notFound();
    if (member.role === "organizer") throw new AppError("conflict", "主办方不能退出自己的活动");
    if (member.state === "left" || member.state === "removed") return;
    await tx
      .update(eventMembers)
      .set({ state: "left", duties: [] })
      .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)));
    await announce(tx, eventId, userId, "left");
  });
}
