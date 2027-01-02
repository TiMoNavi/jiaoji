import { EventInfo, type EventEdit, type OwnedEvent } from "@jiaoji/schema";
import type { EventRuntime } from "./runtime";
import type { Transaction } from "./types";
import { lockedRow, notFound, requireEditable, requireManager } from "./access";
import { eventChatEdits } from "../db";
import { and, eq } from "drizzle-orm";
import { verifiedCreator, type VerifiedCreator } from "./changes";
import { owned } from "./presentation";
import { AppError } from "@jiaoji/server";
import { isDeepStrictEqual } from "node:util";
import { save } from "./draft";
import { randomUUID } from "node:crypto";
import { checkComplete, checkTimes } from "./validation";
import { countsOf } from "./members";
import { checkChatAnnouncement } from "./announcement";

type ProposedEdit = { propose: EventEdit };

type EditAnswer = { id: string; apply: boolean };

// 上游核对会话归属。这里用已有待确认记录再次绑定场次和本人，不能跨场复用同一会话。
async function boundState(
  tx: Transaction,
  eventId: string,
  userId: string,
  conversationId: string,
) {
  await tx
    .insert(eventChatEdits)
    .values({ conversationId, eventId, userId, state: {} })
    .onConflictDoNothing();
  const [saved] = await tx
    .select()
    .from(eventChatEdits)
    .where(eq(eventChatEdits.conversationId, conversationId));
  if (!saved || saved.eventId !== eventId.toLowerCase() || saved.userId !== userId.toLowerCase())
    throw notFound();
  return saved.state;
}

async function lockedConversation(
  runtime: EventRuntime,
  tx: Transaction,
  eventId: string,
  conversationId: string,
  userId: string,
) {
  const { clock } = runtime;

  // 活动行的锁同时挡住对待确认修改的并发读写
  const row = await lockedRow(tx, eventId);
  await requireManager(runtime.signups, userId, eventId, "manage", tx);
  requireEditable(row);
  const count = await countsOf(runtime.signups, eventId, tx);
  const state = await boundState(tx, eventId, userId, conversationId);
  const setState = async (next: typeof state) => {
    await tx
      .update(eventChatEdits)
      .set({ state: next, updatedAt: clock() })
      .where(eq(eventChatEdits.conversationId, conversationId));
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
  { tx, row, current, state, base, setState, userId }: Conversation,
  action: EditAnswer,
  creator: VerifiedCreator,
) {
  const { pending } = state;
  if (!pending || pending.id !== action.id)
    throw new AppError("conflict", "修改已变化，请重新核对预览");
  if (action.apply && !isDeepStrictEqual(base, pending.base)) {
    throw new AppError("conflict", "活动已在其他页面修改，请放弃这次修改后重新提出");
  }
  await setState({ ...state, pending: null });
  if (!action.apply) return current;
  checkChatAnnouncement(pending.edit);
  const saved = await save(runtime, tx, row, pending.edit, { creator, userId });
  return owned(saved, await countsOf(runtime.signups, row.id, tx), userId);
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
): Promise<OwnedEvent> {
  let { pending } = state;
  if (!action) return previewDraft(current, pending);
  const { kind, ...immediate } = action.propose;
  const updated =
    Object.keys(immediate).length > 0
      ? owned(await save(runtime, tx, row, immediate, { userId }), count, userId)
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

async function verifyPendingCreator(
  runtime: EventRuntime,
  userId: string,
  eventId: string,
  conversationId: string,
  action: EditAnswer,
) {
  if (!action.apply) return;
  const [request] = await runtime.db
    .select({ state: eventChatEdits.state })
    .from(eventChatEdits)
    .where(
      and(
        eq(eventChatEdits.conversationId, conversationId),
        eq(eventChatEdits.eventId, eventId),
        eq(eventChatEdits.userId, userId),
      ),
    );
  const pending = request?.state.pending;
  if (pending?.id === action.id) return verifiedCreator(runtime, userId, eventId, pending.edit);
}

/** 草稿可直接写，已发布的活动只把改动保存在本段对话里。确认时锁住同一场活动和对话。 */
export async function chat(
  runtime: EventRuntime,
  userId: string,
  eventId: string,
  conversationId: string,
  action?: { propose: EventEdit } | { id: string; apply: boolean },
): Promise<OwnedEvent> {
  const { db } = runtime;
  const creator =
    action && "id" in action
      ? await verifyPendingCreator(runtime, userId, eventId, conversationId, action)
      : undefined;
  return db.transaction(async (tx): Promise<OwnedEvent> => {
    const conversation = await lockedConversation(runtime, tx, eventId, conversationId, userId);
    if (action && "id" in action) return answerEdit(runtime, conversation, action, creator);
    if (action) checkChatAnnouncement(action.propose);
    if (conversation.row.status === "draft") return proposeDraft(runtime, conversation, action);
    return proposeLive(conversation, action);
  });
}
