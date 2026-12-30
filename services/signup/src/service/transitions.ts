import { outbox } from "@jiaoji/db";
import { outboxMessage, type MemberState } from "@jiaoji/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import { eventMembers } from "../db";
import { notifyDecisions } from "./decisions";
import type { Transaction } from "./types";

// 时间在取得场次锁后由数据库生成。多行一起获批时再按申请顺序错开一微秒，
// 同一系统时钟刻度内接着到的下一人也排在本批之后。
export function queueTime(eventId: string, ids: string[]) {
  const rank =
    ids.length === 1
      ? sql`1`
      : sql`array_position(string_to_array(${ids.join(",")}, ',')::uuid[], ${eventMembers.userId})`;
  return sql`(
    select greatest(clock_timestamp(), max(waitlisted_at)) from ${eventMembers}
    where event_id = ${eventId} and state = 'waitlisted'
  ) + ${rank} * interval '1 microsecond'`;
}

type Change = {
  eventId: string;
  ids: string[];
  state: MemberState;
  now: Date;
  promoted?: boolean;
};

function fields({ eventId, ids, state, now }: Change) {
  return {
    state,
    joinedAt: state === "active" ? now : undefined,
    hasJoined:
      state === "active"
        ? true
        : sql`${eventMembers.hasJoined} OR ${eventMembers.state} = 'active'`,
    waitlistedAt: state === "waitlisted" ? queueTime(eventId, ids) : null,
    pendingDecision: null,
    admissionId: sql`gen_random_uuid()`,
    duties: [],
  };
}

export async function transition(tx: Transaction, change: Change) {
  const { eventId, ids, state, now, promoted } = change;
  if (!ids.length) return;
  if (ids.length > 5000) {
    for (let i = 0; i < ids.length; i += 5000) {
      await transition(tx, { ...change, ids: ids.slice(i, i + 5000) });
    }
    return;
  }
  const rows = await tx
    .update(eventMembers)
    .set(fields(change))
    .where(and(eq(eventMembers.eventId, eventId), inArray(eventMembers.userId, ids)))
    .returning({ id: eventMembers.userId });
  if (!rows.length) return;
  const updated = rows.map(({ id }) => id);
  await notifyDecisions(tx, eventId, updated, now, promoted ? "waitlist_promoted" : "approval");
  await tx
    .insert(outbox)
    .values(
      updated.map((user_id) =>
        outboxMessage("event.member.changed", eventId, { event_id: eventId, user_id, state }),
      ),
    );
}

// 只刷新后台管理列表，不能提前发出会影响真实报名资格的成员变更。
export async function refreshManagement(tx: Transaction, event_id: string, key = event_id) {
  await tx.insert(outbox).values(outboxMessage("event.duties.changed", key, { event_id }));
}
