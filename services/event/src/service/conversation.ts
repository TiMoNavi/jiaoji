import { inspectEnrollment, type EnrollmentCheck } from "./enrollment";
import { EventInfo, type EventEdit, type OwnedEvent } from "@jiaoji/schema";
import type { EventRuntime } from "./runtime";
import type { Counts, Transaction } from "./types";
import { lockedRow, notFound, requireManager } from "./access";
import { eventChatEdits } from "../db";
import { eq } from "drizzle-orm";
import { owned } from "./presentation";
import { AppError } from "@jiaoji/server";
import { isDeepStrictEqual } from "node:util";
import { save } from "./draft";
import { randomUUID } from "node:crypto";
import { checkComplete, checkTimes } from "./validation";
import { countsOf } from "./members";
import { admitPending } from "./lifecycle";

type ProposedEdit = { propose: EventEdit };

type EditAnswer = { id: string; apply: boolean };

async function lockedConversation(
  runtime: EventRuntime,
  tx: Transaction,
  eventId: string,
  conversationId: string,
  userId: string,
  count: Counts,
) {
  const { clock } = runtime;

  // 活动行的锁同时挡住对待确认修改的并发读写
  const row = await lockedRow(tx, eventId);
  const [saved] = await tx
    .select({ state: eventChatEdits.state })
    .from(eventChatEdits)
    .where(eq(eventChatEdits.conversationId, conversationId));
  const state = saved?.state ?? {};
  const setState = async (next: typeof state) => {
    await tx
      .insert(eventChatEdits)
      .values({ conversationId, eventId, userId, state: next })
      .onConflictDoUpdate({
        target: eventChatEdits.conversationId,
        set: { state: next, updatedAt: clock() },
      });
  };
  const current = owned(row, count, userId);
  const base = {
    ...row.info,
    kind: current.kind,
    audience: row.audience,
    join_policy: current.join_policy,
  };

  return { tx, row, current, state, base, setState, count, userId };
}

type Conversation = Awaited<ReturnType<typeof lockedConversation>>;

async function answerEdit(
  runtime: EventRuntime,
  { tx, row, current, state, base, setState, count, userId }: Conversation,
  action: EditAnswer,
  review?: EnrollmentCheck,
) {
  const { pending } = state;
  if (!pending || pending.id !== action.id)
    throw new AppError("conflict", "修改已变化，请重新核对预览");
  if (action.apply && !isDeepStrictEqual(base, pending.base)) {
    throw new AppError("conflict", "活动已在其他页面修改，请放弃这次修改后重新提出");
  }
  await setState({ ...state, pending: null });
  return action.apply
    ? owned(await save(runtime, tx, row, pending.edit, review), count, userId)
    : current;
}

function previewDraft(current: OwnedEvent, pending: Conversation["state"]["pending"]): OwnedEvent {
  if (!pending) return current;
  return {
    ...current,
    pending: { id: pending.id, edit: pending.edit },
    kind: pending.edit.kind ?? current.kind,
  };
}

async function proposeDraft(
  runtime: EventRuntime,
  { tx, row, current, state, setState, count, userId }: Conversation,
  action?: ProposedEdit,
  review?: EnrollmentCheck,
): Promise<OwnedEvent> {
  let { pending } = state;
  if (!action) return previewDraft(current, pending);
  const { kind, ...immediate } = action.propose;
  const updated =
    Object.keys(immediate).length > 0
      ? owned(await save(runtime, tx, row, immediate, review), count, userId)
      : current;
  const nextBase = {
    ...updated.info,
    kind: updated.kind,
    audience: updated.audience,
    join_policy: updated.join_policy,
  };
  if (kind && kind !== updated.kind) {
    pending = {
      id: randomUUID(),
      edit: { ...pending?.edit, kind },
      base: nextBase,
    };
  } else if (pending) {
    // Other draft fields stay editable in the live preview. Keep the pending type
    // confirmation based on that latest preview so confirming it does not conflict.
    pending = { ...pending, base: nextBase };
  }
  await setState({ ...state, pending: pending ?? null });
  return previewDraft(updated, pending);
}

async function proposeLive(
  { row, current, state, base, setState }: Conversation,
  action?: ProposedEdit,
): Promise<OwnedEvent> {
  let { pending } = state;
  if (action) {
    const edit = { ...pending?.edit, ...action.propose };
    const info = EventInfo.parse({ ...row.info, ...edit });
    checkTimes(info);
    checkComplete(info);
    pending = { id: randomUUID(), edit, base: pending?.base ?? base };
    await setState({ ...state, pending });
  }
  if (!pending) return current;
  const { id, edit } = pending;
  return {
    ...current,
    pending: { id, edit },
    info: EventInfo.parse({ ...row.info, ...edit }),
    kind: edit.kind ?? current.kind,
    audience: edit.audience ?? current.audience,
    join_policy: edit.join_policy ?? current.join_policy,
  };
}

async function checkChatEnrollment(
  runtime: EventRuntime,
  eventId: string,
  conversationId: string,
  action?: ProposedEdit | EditAnswer,
) {
  if (!action) return;
  if ("propose" in action) {
    if (action.propose.join_policy !== "roster") return;
  } else {
    if (!action.apply) return;
    const [saved] = await runtime.db
      .select({ state: eventChatEdits.state })
      .from(eventChatEdits)
      .where(eq(eventChatEdits.conversationId, conversationId));
    const pending = saved?.state.pending;
    if (pending?.id !== action.id || pending.edit.join_policy !== "roster") return;
  }
  return inspectEnrollment(runtime, eventId, "switch");
}

/** 草稿可直接写，已发布的活动只把改动保存在本段对话里。确认时锁住同一场活动和对话。 */
export async function chat(
  runtime: EventRuntime,
  userId: string,
  eventId: string,
  conversationId: string,
  action?: { propose: EventEdit } | { id: string; apply: boolean },
): Promise<OwnedEvent> {
  const { chats, signups, db } = runtime;

  const found = await chats.find(userId, conversationId, "event");
  if (!found || found.eventId !== eventId) throw notFound();
  await requireManager(signups, userId, eventId);
  const review = await checkChatEnrollment(runtime, eventId, conversationId, action);
  const count = await countsOf(signups, eventId);
  const result = await db.transaction(async (tx): Promise<OwnedEvent> => {
    const conversation = await lockedConversation(
      runtime,
      tx,
      eventId,
      conversationId,
      userId,
      count,
    );
    if (action && "id" in action) return answerEdit(runtime, conversation, action, review);
    if (conversation.row.status === "draft")
      return proposeDraft(runtime, conversation, action, review);
    return proposeLive(conversation, action);
  });
  const applied = action && "id" in action && action.apply;
  if (applied && result.status === "published" && result.join_policy === "open") {
    await admitPending(runtime, eventId);
  }
  return result;
}
