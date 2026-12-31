import { createHash } from "node:crypto";
import { outbox } from "@jiaoji/db";
import { outboxMessage } from "@jiaoji/schema";
import type { SignupRuntime } from "./runtime";
import { eventMembers } from "../db";
import { and, asc, eq, inArray } from "drizzle-orm";
import type {
  EventDuty,
  EventMember,
  InternalApi,
  SIGNUP_DIRECTORY,
  EventRole,
  MemberState,
  PeopleVisibility,
} from "@jiaoji/schema";
import { byCode, gate, requireManager } from "./access";
import {
  activeCount,
  activeIds,
  applicationOrder,
  memberRow,
  notFound,
  visibleJoinedAt,
} from "./members";
import { AppError } from "@jiaoji/server";
import { memberCan } from "@jiaoji/policy";

async function canRead(runtime: SignupRuntime, userId: string, eventId: string) {
  const member = await memberRow(runtime.db, eventId, userId);
  if (!memberCan(member, "manage")) throw notFound();
  if (member?.role !== "organizer" && (await gate(runtime, eventId))?.status !== "published")
    throw notFound();
}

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

  await canRead(runtime, userId, eventId);
  const members = await db
    .select()
    .from(eventMembers)
    .where(
      and(
        eq(eventMembers.eventId, eventId),
        inArray(eventMembers.state, ["active", "pending", "removed", "waitlisted"]),
      ),
    )
    .orderBy(asc(eventMembers.waitlistedAt), ...applicationOrder);
  const ids = members.map((member) => member.userId);
  const cards = await cardsOf(ids);
  await canRead(runtime, userId, eventId);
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
        ...(member.pendingDecision ? { pending_decision: member.pendingDecision } : {}),
        ...(member.waitlistedAt ? { waitlisted_at: member.waitlistedAt.toISOString() } : {}),
        joined_at: visibleJoinedAt(member),
      },
    ];
  });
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
    const event = await runtime.events.lockedGate(tx, eventId);
    if (event.status !== "published") throw notFound();
    await requireManager(tx, userId, eventId);
    const owner = (await memberRow(tx, eventId, userId))?.role === "organizer";
    const target = await memberRow(tx, eventId, targetId);
    if (!target || target.state !== "active") {
      throw new AppError("not_found", "这位成员不在活动中");
    }
    if (target.role === "organizer") throw new AppError("conflict", "创建者不需要另设身份");
    if (target.pendingDecision) throw new AppError("conflict", "这份报名正在处理，请稍后刷新名单");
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
  const admission = viewer?.admissionId ?? null;
  const scope = { visibility, insider, visible };
  const scope_revision = createHash("sha256")
    .update(JSON.stringify({ event: event.id, userId, admission, organizer, ...scope }))
    .digest("hex");
  return { id: event.id, admission, scope: { ...scope, scope_revision } };
}

/** 入口再核对发布状态及场外公开范围，候选编号不交付给浏览器。 */
export async function people(
  runtime: SignupRuntime,
  code: string,
  userId: string | null,
  scopeOnly = false,
): ReturnType<InternalApi<typeof SIGNUP_DIRECTORY>["people"]> {
  const before = await peopleAccess(runtime, code, userId);
  if (scopeOnly) return { ...before.scope, total: 0, items: [] };
  const total = await activeCount(runtime.db, before.id);
  if (!before.scope.visible) return { ...before.scope, total, items: [] };
  const items = await visibleMemberRows(runtime, before.id);
  // 读取账号期间可能已退场、换邀请码或收紧名单可见性。
  const latest = await peopleAccess(runtime, code, userId);
  if (before.id !== latest.id || before.admission !== latest.admission) throw notFound();
  if (latest.scope.visible && before.scope.scope_revision !== latest.scope.scope_revision)
    throw notFound();
  return { ...latest.scope, total, items: latest.scope.visible ? items : [] };
}
