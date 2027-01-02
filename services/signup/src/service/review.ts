import { randomUUID } from "node:crypto";
import type { AdmissionDecision, EventGate, MemberAction } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq, inArray, sql } from "drizzle-orm";
import { eventMembers } from "../db";
import { requireManager } from "./access";
import { changed, commitAction, preflight, targets, type Request } from "./actions";
import { memberRow, notFound } from "./members";
import { checkHost, type HostCheck } from "./registration";
import { canPromote, replenish } from "./queue";
import { refreshManagement } from "./transitions";
import { resumeKey, resumeAfterUndo } from "./restore";
import type { SignupRuntime } from "./runtime";
import type { MemberRow, Transaction } from "./types";

function delayed(request: Request): request is Request & Pick<AdmissionDecision, "action"> {
  return !!request.undoable && ["approve", "reject", "remove"].includes(request.action);
}

function matching(eventId: string, decisionId: string) {
  return and(
    eq(eventMembers.eventId, eventId),
    sql`${eventMembers.pendingDecision}->>'id' = ${decisionId.toLowerCase()}`,
  );
}

function decisionGroup(tx: Transaction, eventId: string, decisionId: string) {
  return tx
    .select({
      id: eventMembers.userId,
      state: eventMembers.state,
      decision: eventMembers.pendingDecision,
    })
    .from(eventMembers)
    .where(matching(eventId, decisionId));
}

async function repeated(tx: Transaction, rows: MemberRow[], request: Request) {
  if (!rows.some((row) => row.pendingDecision)) return;
  const first = rows[0]?.pendingDecision;
  if (
    first &&
    request.undoable &&
    first.by === request.by &&
    first.action === request.action &&
    rows.every((row) => row.pendingDecision?.id === first.id) &&
    (await decisionGroup(tx, request.eventId, first.id)).length === rows.length
  )
    return first;
  throw new AppError("conflict", "有人正在处理这份报名，请稍后刷新名单");
}

function unchanged(rows: MemberRow[], request: Request) {
  if (!rows.length || rows.some((row) => row.role === "organizer")) return false;
  return rows.every(({ state }) => {
    if (request.action === "remove") return state === "removed";
    if (request.action === "approve") return state === "active" || state === "waitlisted";
    return request.action === "promote" && state === "active";
  });
}

async function schedule(
  tx: Transaction,
  request: Request & Pick<AdmissionDecision, "action">,
  now: Date,
) {
  const { action, by, eventId, ids } = request;
  const due = new Date(now.getTime() + 5000).toISOString();
  const decision = { id: randomUUID(), by, action, due };
  await tx
    .update(eventMembers)
    .set({ pendingDecision: decision })
    .where(and(eq(eventMembers.eventId, eventId), inArray(eventMembers.userId, ids)));
  await refreshManagement(tx, eventId);
  return decision;
}

function normalize(input: Request) {
  return {
    ...input,
    by: input.by.toLowerCase(),
    eventId: input.eventId.toLowerCase(),
    ids: [...new Set(input.ids.map((id) => id.toLowerCase()))],
  };
}

export async function requestAction(runtime: SignupRuntime, input: Request) {
  const request = normalize(input);
  const { eventId, by, action } = request;
  await requireManager(runtime.db, by, eventId);
  const before = await targets(runtime.db, request);
  const host =
    action === "approve" || action === "promote" || (action === "remove" && !request.undoable)
      ? await checkHost(runtime, eventId)
      : undefined;
  return runtime.db.transaction(async (tx) => {
    const event = await runtime.events.lockedGate(tx, eventId);
    if (event.status !== "published") throw notFound();
    await requireManager(tx, by, eventId);
    const rows = await targets(tx, request).for("share");
    if (rows.length !== request.ids.length) throw changed();
    // 旧页面的“放回来”与“通过”都用 approve。以操作时看到的状态区分，不能放行新的申请。
    if (request.expected_state && rows.some((row) => row.state !== request.expected_state))
      throw changed();
    if (
      rows.some(
        (row, i) =>
          row.admissionId !== before[i]?.admissionId ||
          row.state !== before[i]?.state ||
          row.decisionRevision !== before[i]?.decisionRevision,
      )
    )
      throw changed();
    const prior = await repeated(tx, rows, request);
    if (prior) return prior;
    if (unchanged(rows, request)) return;
    await preflight(runtime, tx, event, rows, request, host);
    if (delayed(request)) return schedule(tx, request, runtime.clock());
    await commitAction(runtime, tx, event, rows, request, host);
  });
}

export function setMember(
  runtime: SignupRuntime,
  by: string,
  eventId: string,
  targetId: string,
  action: MemberAction,
) {
  return requestAction(runtime, { by, eventId, ids: [targetId], action });
}

export async function clearDecision(
  runtime: SignupRuntime,
  tx: Transaction,
  event: EventGate,
  decisionId: string,
  host?: HostCheck,
) {
  const affected = await tx
    .update(eventMembers)
    // 使已取过申请快照、仍在等待创建者预核的重试作废，不改变本次入场身份。
    .set({ pendingDecision: null, decisionRevision: sql`${eventMembers.decisionRevision} + 1` })
    .where(matching(event.id, decisionId))
    .returning({ state: eventMembers.state });
  const reserved = affected.some((row) => row.state === "waitlisted");
  const resume = !host && reserved && (await canPromote(tx, event, runtime.clock()));
  await refreshManagement(tx, event.id);
  if (resume) await refreshManagement(tx, event.id, resumeKey(event.id));
  if (reserved && host) await replenish(runtime, tx, event, host);
  return resume ? event : undefined;
}

type Undo = { userId: string; eventId: string; decisionId: string; targetId?: string };

async function cancelDecision(runtime: SignupRuntime, input: Undo) {
  const { eventId, userId, decisionId, targetId } = input;
  return runtime.db.transaction(async (tx) => {
    const event = await runtime.events.lockedGate(tx, eventId);
    if (event.status !== "published") throw notFound();
    await requireManager(tx, userId, eventId);
    const manager = await memberRow(tx, event.id, userId, true);
    const group = await decisionGroup(tx, event.id, decisionId);
    if (targetId && group.length && (group.length !== 1 || group[0]!.id !== targetId.toLowerCase()))
      throw new AppError("conflict", "请从原来的批量操作中撤销");
    const decision = group[0]?.decision;
    if (!decision || Date.parse(decision.due) <= runtime.clock().getTime())
      throw new AppError("conflict", "撤销时间已过或操作已撤销，请刷新名单");
    if (manager?.role !== "organizer" && decision.by !== userId.toLowerCase())
      throw new AppError("forbidden", "只能撤销自己的操作");
    return clearDecision(runtime, tx, event, decision.id);
  });
}

export async function undo(
  runtime: SignupRuntime,
  userId: string,
  eventId: string,
  decisionId: string,
  targetId?: string,
) {
  const input = { eventId, userId, decisionId, targetId };
  // 先在原锁内提交撤销。核对创建者无论耗时多久都不会让已撤销的移出生效。
  const event = await cancelDecision(runtime, input);
  if (event) await resumeAfterUndo(runtime, event);
}
