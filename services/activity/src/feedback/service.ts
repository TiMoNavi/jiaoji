import type { ActivityFeedback, FeedbackInput } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq } from "drizzle-orm";
import { activityFeedback as forms } from "../db";
import { lockEvent } from "../service/store";
import { participant, requireOpen, stateAt, type FeedbackRuntime } from "./access";
import { replaceCounts } from "./totals";

type Scope = Awaited<ReturnType<typeof participant>>;
type Row = typeof forms.$inferSelect;
const blank = { version: 0, opinion: null, topic: null };

function mine(scope: Scope) {
  return and(
    eq(forms.eventId, scope.eventId),
    eq(forms.userId, scope.userId),
    eq(forms.instanceId, scope.instanceId),
  );
}

function visible(row: Row | undefined, scope: Scope): FeedbackInput {
  if (row?.admissionId !== scope.admissionId) return blank;
  return { version: row.version, opinion: row.opinion, topic: row.topic };
}

export async function readFeedback(
  runtime: FeedbackRuntime,
  eventId: string,
  userId: string,
  instanceId?: string,
): Promise<ActivityFeedback> {
  const scope = await participant(runtime, eventId, userId, instanceId);
  const state = stateAt(scope.endsAt, runtime.clock());
  if (state !== "open") return { state, ...blank };
  const [row] = await runtime.db.select().from(forms).where(mine(scope));
  const confirmed = await participant(runtime, eventId, userId, instanceId);
  if (confirmed.admissionId !== scope.admissionId)
    throw new AppError("conflict", "入场记录已变化，请刷新后重试");
  const latest = stateAt(confirmed.endsAt, runtime.clock());
  return { state: latest, ...(latest === "open" ? visible(row, scope) : blank) };
}

function revision(current: FeedbackInput, input: FeedbackInput, previous: Row | undefined) {
  const same = current.opinion === input.opinion && current.topic === input.topic;
  if (same && input.version <= current.version) return null;
  if (input.version !== current.version)
    throw new AppError("conflict", "评价已变化，请刷新后再修改");
  // 重新入场时本人先看到空白，但新版本不能重用上次号码，否则迟到的修改会覆盖本次作答。
  return (previous?.version ?? 0) + 1;
}

export async function saveFeedback(
  runtime: FeedbackRuntime,
  eventId: string,
  userId: string,
  input: FeedbackInput,
  instanceId?: string,
): Promise<ActivityFeedback> {
  const before = await participant(runtime, eventId, userId, instanceId);
  requireOpen(before.endsAt, runtime.clock());
  return runtime.db.transaction(async (tx) => {
    const scope = runtime.events.lockedGate
      ? await participant(runtime, eventId, userId, instanceId, tx)
      : before;
    if (scope.admissionId !== before.admissionId)
      throw new AppError("conflict", "入场记录已变化，请刷新后重试");
    await lockEvent(tx, eventId);
    const [previous] = await tx.select().from(forms).where(mine(scope)).for("update");
    requireOpen(scope.endsAt, runtime.clock());
    const current = visible(previous, scope);
    const version = revision(current, input, previous);
    if (!version) return { state: "open", ...current };
    const next = { ...input, version };
    const fields = { ...next, admissionId: scope.admissionId };
    await tx
      .insert(forms)
      .values({ eventId, userId, instanceId: scope.instanceId, ...fields })
      .onConflictDoUpdate({
        target: [forms.eventId, forms.userId, forms.instanceId],
        set: fields,
      });
    await replaceCounts(tx, eventId, scope.instanceId, previous, next);
    return { state: "open", ...next };
  });
}
