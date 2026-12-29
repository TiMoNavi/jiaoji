import { notifyDecisions } from "./decisions";
import type { SignupRuntime } from "./runtime";
import { eventMembers } from "../db";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type {
  EventDuty,
  EventMember,
  EventPeople,
  EventRole,
  MemberAction,
  MemberState,
  PeopleVisibility,
} from "@jiaoji/schema";
import { announce, assertAdmission, assertSeat, byCode, lockEvent, requireManager } from "./access";
import { activeCount, applicationOrder, memberRow, publishedAmong } from "./members";
import { AppError } from "@jiaoji/server";
import { memberCan } from "@jiaoji/policy";
import { checkHost, requireAnswers } from "./registration";

async function visibleMemberRows(runtime: SignupRuntime, eventId: string) {
  const { db, cardsOf } = runtime;

  const joined = await db
    .select({
      userId: eventMembers.userId,
      role: eventMembers.role,
      joinedAt: eventMembers.joinedAt,
    })
    .from(eventMembers)
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.state, "active")))
    .orderBy(asc(eventMembers.joinedAt));
  const cards = await cardsOf(joined.map((m) => m.userId));
  const rows = joined.flatMap((member) => {
    const card = cards.get(member.userId);
    return card?.status === "active"
      ? [{ ...member, name: card.displayName, handle: card.handle }]
      : [];
  });
  return rows;
}

export async function members(
  runtime: SignupRuntime,
  userId: string,
  eventId: string,
): Promise<EventMember[]> {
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
  const publishedIds = await publishedAmong(runtime, ids);
  return members.flatMap((member) => {
    const card = cards.get(member.userId);
    if (!card) return [];
    return [
      {
        user_id: member.userId,
        display_name: card.displayName,
        has_profile: publishedIds.has(member.userId),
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
    await tx
      .update(eventMembers)
      .set({ duties: [...new Set(duties)] })
      .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, targetId)));
  });
}

/**
 * 活动主页上的参加者名单。主办方总能看到；其余人按 people_visibility：
 * members 要求已入场，public 允许场外读者查看本人明确公开发布的成员。
 * 只给昵称、handle、身份和入场时间。
 */
export async function people(
  runtime: SignupRuntime,
  code: string,
  userId: string | null,
): Promise<EventPeople> {
  const { db } = runtime;

  const event = await byCode(runtime, code);
  const viewer = userId ? await memberRow(db, event.id, userId) : undefined;
  const organizer = memberCan(viewer, "manage");
  const insider = organizer || viewer?.state === "active";
  const visibility = event.people_visibility as PeopleVisibility;
  const total = await activeCount(db, event.id);
  const visible = organizer || visibility === "public" || (visibility === "members" && insider);
  if (!visible) return { visibility, visible: false, total, items: [] };
  const rows = await visibleMemberRows(runtime, event.id);
  const publishedIds = await publishedAmong(
    runtime,
    rows.map((person) => person.userId),
    !insider,
  );
  return {
    visibility,
    visible: true,
    total,
    items: rows
      .filter((person) => insider || publishedIds.has(person.userId))
      .map((person) => ({
        handle: person.handle,
        display_name: person.name,
        has_profile: publishedIds.has(person.userId),
        role: person.role as EventRole,
        joined_at: person.joinedAt?.toISOString() ?? null,
      })),
  };
}
