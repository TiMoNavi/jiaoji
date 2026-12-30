import { outbox } from "@jiaoji/db";
import { outboxMessage } from "@jiaoji/schema";
import { notifyDecisions } from "./decisions";
import type { SignupRuntime } from "./runtime";
import { eventMembers } from "../db";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type {
  EventDuty,
  EventMember,
  InternalApi,
  SIGNUP_DIRECTORY,
  EventRole,
  MemberAction,
  MemberState,
  PeopleVisibility,
} from "@jiaoji/schema";
import { announce, assertAdmission, assertSeat, byCode, lockEvent, requireManager } from "./access";
import { activeCount, activeIds, applicationOrder, memberRow, notFound } from "./members";
import { AppError } from "@jiaoji/server";
import { memberCan } from "@jiaoji/policy";
import { checkHost, requireAnswers } from "./registration";

async function visibleMemberRows(runtime: SignupRuntime, eventId: string) {
  const { db, cardsOf } = runtime;

  const cards = await cardsOf(await activeIds(runtime, eventId));
  const joined = await db
    .select({
      userId: eventMembers.userId,
      role: eventMembers.role,
      joinedAt: eventMembers.joinedAt,
    })
    .from(eventMembers)
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.state, "active")))
    .orderBy(asc(eventMembers.joinedAt));
  return joined.flatMap((member) => {
    const card = cards.get(member.userId);
    if (card?.status !== "active") return [];
    return [
      {
        user_id: member.userId,
        display_name: card.displayName,
        handle: card.handle,
        role: member.role as EventRole,
        joined_at: member.joinedAt?.toISOString() ?? null,
      },
    ];
  });
}

export async function members(
  runtime: SignupRuntime,
  userId: string,
  eventId: string,
): Promise<Omit<EventMember, "has_profile">[]> {
  const { db, cardsOf } = runtime;

  await requireManager(db, userId, eventId);
  const members = await db
    .select()
    .from(eventMembers)
    .where(
      and(
        eq(eventMembers.eventId, eventId),
        inArray(eventMembers.state, ["active", "pending", "removed"]),
      ),
    )
    .orderBy(...applicationOrder);
  const ids = members.map((member) => member.userId);
  const cards = await cardsOf(ids);
  await requireManager(db, userId, eventId);
  return members.flatMap((member) => {
    const card = cards.get(member.userId);
    if (!card) return [];
    return [
      {
        user_id: member.userId,
        display_name: card.displayName,
        role: member.role as EventRole,
        duties: member.duties as EventDuty[],
        state: member.state as MemberState,
        joined_at: member.joinedAt?.toISOString() ?? null,
      },
    ];
  });
}

import type { Transaction } from "./types";
async function manageableTarget(
  tx: Transaction,
  userId: string,
  eventId: string,
  targetId: string,
  action: MemberAction,
) {
  const owner = (await memberRow(tx, eventId, userId))?.role === "organizer";
  const [target] = await tx
    .select({
      role: eventMembers.role,
      duties: eventMembers.duties,
      state: eventMembers.state,
      joinedAt: eventMembers.joinedAt,
      admissionId: eventMembers.admissionId,
    })
    .from(eventMembers)
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, targetId)));
  if (!target || target.state === "left") {
    throw new AppError("not_found", "这位成员不在活动中");
  }
  if (target.role === "organizer") throw new AppError("conflict", "不能对主办方做这个操作");
  if (target.duties.includes("admin") && !owner) {
    throw new AppError("forbidden", "只有创建者能移出管理员");
  }
  if (action === "reject" && target.state !== "pending") {
    throw new AppError("conflict", "只能拒绝待审批的申请");
  }
  if (action === "allow_reapply" && target.state !== "removed") {
    throw new AppError("conflict", "只能允许仍被移出的人重新报名，请刷新名单");
  }
  return target;
}

// 拒绝当前申请和允许重新报名都不占位。放回来则与审批一样，需要核对名额和必答题。
const requestedStates = {
  approve: "active",
  reject: "left",
  remove: "removed",
  allow_reapply: "left",
} satisfies Record<MemberAction, MemberState>;

export async function setMember(
  runtime: SignupRuntime,
  userId: string,
  eventId: string,
  targetId: string,
  action: MemberAction,
) {
  await requireManager(runtime.db, userId, eventId);
  const prior = action === "approve" ? await memberRow(runtime.db, eventId, targetId) : null;
  const host = action === "approve" ? await checkHost(runtime, eventId) : null;
  await runtime.db.transaction(async (tx) => {
    const event = await runtime.events.lockedGate(tx, eventId);
    await requireManager(tx, userId, eventId);
    const target = await manageableTarget(tx, userId, eventId, targetId, action);
    const state = requestedStates[action];
    if (target.state === state) return;
    const now = runtime.clock();
    if (state === "active" || action === "allow_reapply") assertAdmission(event, now);
    if (state === "active") {
      await assertSeat(tx, event);
      if (
        !host ||
        !prior ||
        target.admissionId !== prior.admissionId ||
        target.state !== prior.state
      ) {
        throw new AppError("conflict", "申请状态已变化，请刷新名单后再决定");
      }
      await requireAnswers(runtime, tx, eventId, targetId);
      await host(tx);
    }
    const joinedAt = state === "active" ? now : target.joinedAt;
    await changeState(tx, eventId, targetId, state, joinedAt, now);
  });
}

async function changeState(
  tx: Transaction,
  eventId: string,
  targetId: string,
  state: MemberState,
  joinedAt: Date | null,
  now: Date,
) {
  await tx
    .update(eventMembers)
    .set({
      state,
      joinedAt,
      admissionId: sql`gen_random_uuid()`,
      duties: [],
    })
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, targetId)));
  await notifyDecisions(tx, eventId, [targetId], now);
  await announce(tx, eventId, targetId, state);
}

export async function setDuties(
  runtime: SignupRuntime,
  userId: string,
  eventId: string,
  targetId: string,
  duties: EventDuty[],
) {
  const { db } = runtime;

  await db.transaction(async (tx) => {
    await lockEvent(tx, eventId);
    await requireManager(tx, userId, eventId);
    const owner = (await memberRow(tx, eventId, userId))?.role === "organizer";
    const target = await memberRow(tx, eventId, targetId);
    if (!target || target.state !== "active") {
      throw new AppError("not_found", "这位成员不在活动中");
    }
    if (target.role === "organizer") throw new AppError("conflict", "创建者不需要另设身份");
    const touchesAdmin = target.duties.includes("admin") || duties.includes("admin");
    if (touchesAdmin && !owner) {
      throw new AppError("forbidden", "只有创建者能任免管理员");
    }
    const next = [...new Set(duties)];
    if (
      next.length === target.duties.length &&
      next.every((value, i) => value === target.duties[i])
    )
      return;
    await tx
      .update(eventMembers)
      .set({ duties: next })
      .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, targetId)));
    await tx
      .insert(outbox)
      .values(outboxMessage("event.duties.changed", eventId, { event_id: eventId }));
  });
}

async function peopleAccess(runtime: SignupRuntime, code: string, userId: string | null) {
  const event = await byCode(runtime, code);
  const viewer = userId ? await memberRow(runtime.db, event.id, userId) : undefined;
  const organizer = memberCan(viewer, "manage");
  const insider = organizer || viewer?.state === "active";
  const visibility = event.people_visibility as PeopleVisibility;
  const visible = organizer || visibility === "public" || (visibility === "members" && insider);
  return { id: event.id, admission: viewer?.admissionId, scope: { visibility, insider, visible } };
}

/** 入口再核对发布状态及场外公开范围，候选编号不交付给浏览器。 */
export async function people(
  runtime: SignupRuntime,
  code: string,
  userId: string | null,
): ReturnType<InternalApi<typeof SIGNUP_DIRECTORY>["people"]> {
  const before = await peopleAccess(runtime, code, userId);
  const total = await activeCount(runtime.db, before.id);
  if (!before.scope.visible) return { ...before.scope, total, items: [] };
  const items = await visibleMemberRows(runtime, before.id);
  // 读取账号期间可能已退场、换邀请码或收紧名单可见性。
  const latest = await peopleAccess(runtime, code, userId);
  if (before.id !== latest.id || before.admission !== latest.admission) throw notFound();
  return { ...latest.scope, total, items: latest.scope.visible ? items : [] };
}
