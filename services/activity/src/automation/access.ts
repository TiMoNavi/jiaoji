import { createHash } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { AUTOMATION_ATTEMPT_FEN, AutomationAccess, findBlock } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { lte, sql } from "drizzle-orm";
import { draftBudgets } from "../db";
import type { Authority } from "../service/authority";
import { assertBeforeEnd, deadlineOf, manager, notFound } from "../service/permissions";
import { createActivityRuntime } from "../service/runtime";
import { membersOf } from "../service/states";
import { find, withEventLock } from "../service/store";
import type { ActivityEvents, ActivitySignups, Row, Transaction } from "../service/types";

const changed = () => new AppError("conflict", "起草权限或板块已变化，请刷新后台后重试");

function binding(row: Row, access: Authority, input: AutomationAccess, now: Date) {
  const { actor, members, event } = access;
  const admission = members.admissions.get(actor.userId);
  if (!admission || actor.role !== "organizer") throw changed();
  assertBeforeEnd(deadlineOf(event), now);
  const block = findBlock(row.kind);
  if (row.kind !== input.kind || block?.engine !== "automation" || !block.automation)
    throw notFound();
  if (!row.open || row.version !== input.version || row.kindVersion !== block.version)
    throw changed();
  const revision = createHash("sha256")
    .update(
      JSON.stringify([
        row.eventId,
        row.id,
        row.version,
        row.kind,
        row.kindVersion,
        event?.ends_at,
        actor.userId,
        actor.participant,
        actor.onsite,
        admission,
        members.roles.get(actor.userId),
        block.automation,
      ]),
    )
    .digest("hex");
  if (input.expected_revision !== undefined && input.expected_revision !== revision)
    throw changed();
  return { revision, maximumFen: block.automation.maximumFen };
}

// 同一场的同类板块共享一行。删除实例不会退回预算，重试也按一次新的外部请求预留。
async function reserve(tx: Transaction, { eventId, kind }: Row, maximumFen: number) {
  const cost = AUTOMATION_ATTEMPT_FEN;
  if (!Number.isSafeInteger(maximumFen) || maximumFen < cost) throw changed();
  const [reserved] = await tx
    .insert(draftBudgets)
    .values({ eventId, kind, reservedFen: cost })
    .onConflictDoUpdate({
      target: [draftBudgets.eventId, draftBudgets.kind],
      set: { reservedFen: sql`${draftBudgets.reservedFen} + ${cost}` },
      setWhere: lte(draftBudgets.reservedFen, maximumFen - cost),
    })
    .returning({ amount: draftBudgets.reservedFen });
  if (!reserved) throw new AppError("rate_limited", "本场这类起草的额度已用完，请直接填写");
}

export function automationAccess(
  db: Db,
  signups: ActivitySignups,
  events: ActivityEvents,
  clock = () => new Date(),
) {
  const runtime = createActivityRuntime(db, clock, async () => new Map(), signups, events);
  return async (request: AutomationAccess) => {
    const result = AutomationAccess.safeParse(request);
    if (!result.success) throw new AppError("validation_failed", "请从活动后台重新打开起草");
    const input = result.data;
    const eventId = input.event_id.toLowerCase();
    const actor = await manager(runtime, eventId, input.user_id.toLowerCase());
    const before = { actor, members: await membersOf(runtime, eventId) };
    return withEventLock(runtime, eventId, before, async (tx, current) => {
      const row = await find(tx, eventId, input.activity_id, true);
      const { revision, maximumFen } = binding(row, current, input, clock());
      if (input.charge) await reserve(tx, row, maximumFen);
      return { revision };
    });
  };
}
