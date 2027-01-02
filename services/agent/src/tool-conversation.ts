import { setTimeout as wait } from "node:timers/promises";
import type { Db } from "@jiaoji/db";
import type { ToolConversation, ToolOwner } from "@jiaoji/schema";
import { AppError, redactContacts, type ToolContext } from "@jiaoji/server";
import { and, count, desc, eq, isNull, lte } from "drizzle-orm";
import { agentRuns, conversations, messages } from "./db";
import type { EventChatApi } from "./event-chat";
import type { activeTurn } from "./delegation";
import { profileLink } from "./store";

type Turn = ReturnType<typeof activeTurn>;
export type CheckedContext = ToolContext & { turn?: Turn };
export type ToolAccess = {
  module: ToolConversation["module"];
  evidence: "none" | "count" | "history";
};
type Call = { owner: ToolOwner; turn: Turn; access: ToolAccess };

function deny(): never {
  throw new AppError("forbidden", "本轮已失效，请重新打开对话");
}

function own({ owner, access }: Call) {
  return and(
    eq(conversations.id, owner.conversationId),
    eq(conversations.userId, owner.userId),
    eq(conversations.module, access.module),
    isNull(conversations.deletedAt),
  );
}

// 消息必须是此会话的最后一行，不能先筛选用户消息，否则结束后的旧回合仍然会命中。
async function active(db: Db, call: Call) {
  const { owner, turn, access } = call;
  const [head] = await db
    .select({
      eventId: conversations.eventId,
      state: conversations.state,
      role: messages.role,
      seq: messages.seq,
    })
    .from(conversations)
    .innerJoin(agentRuns, eq(agentRuns.conversationId, conversations.id))
    .innerJoin(messages, eq(messages.conversationId, conversations.id))
    .where(and(own(call), eq(agentRuns.runId, turn.runId), eq(agentRuns.status, "running")))
    .orderBy(desc(messages.seq))
    .limit(1);
  if (head?.role !== "user" || head.seq !== owner.turn || !(await turn.current())) deny();
  if (access.module === "event") {
    if (turn.admissionId) deny();
    return { eventId: head.eventId, admissionId: null };
  }
  const scope = profileLink(head);
  if (scope.admissionId !== (turn.admissionId ?? null)) deny();
  if ((scope.eventId === null) !== (scope.admissionId === null)) deny();
  return scope;
}

// 已有回合锁，同轮并发请求等待第一次创建完成。等待活动服务时不占数据库连接。
async function draftId(db: Db, events: EventChatApi, call: Call) {
  if (!(await call.turn.claimDraft())) {
    // 内部建草稿请求限时五秒，另留半秒等发起方写入绑定。
    const until = Date.now() + 5500;
    do {
      await wait(100);
      const { eventId } = await active(db, call);
      if (eventId) return eventId;
    } while (Date.now() < until);
    return deny();
  }
  const existing = await active(db, call);
  if (existing.eventId) return existing.eventId;
  const draft = await events.createChatDraft({ user_id: call.owner.userId });
  await active(db, call);
  const [row] = await db
    .update(conversations)
    .set({ eventId: draft.event_id })
    .where(and(own(call), isNull(conversations.eventId)))
    .returning({ id: conversations.id });
  if (!row) deny();
  return draft.event_id;
}

async function evidence(db: Db, { owner, access }: Call) {
  const empty = { userTexts: [] as string[], userTextCount: 0, latestUserAt: null };
  if (access.evidence === "none") return empty;
  const where = and(
    eq(messages.conversationId, owner.conversationId),
    eq(messages.role, "user"),
    lte(messages.seq, owner.turn),
  );
  if (access.evidence === "count") {
    const [total] = await db.select({ value: count() }).from(messages).where(where);
    return { ...empty, userTextCount: total!.value };
  }
  const query = db
    .select({ text: messages.content, at: messages.createdAt })
    .from(messages)
    .where(where)
    .orderBy(desc(messages.seq));
  const rows = await (access.module === "event" ? query.limit(100) : query);
  const userTexts = rows.map(({ text }) => redactContacts(text ?? "").text);
  const latestUserAt = access.module === "profile" ? (rows[0]?.at?.toISOString() ?? null) : null;
  return { userTextCount: userTexts.length, userTexts, latestUserAt };
}

export async function toolConversation(
  db: Db,
  events: EventChatApi,
  call: Call,
): Promise<ToolConversation> {
  const {
    owner,
    access: { module },
  } = call;
  if (owner.eventId || owner.conversation) deny();
  const binding = await active(db, call);
  if (module === "event") {
    // 原活动已删而解绑通知尚未送达时，查不到旧场不能据此新建。
    binding.eventId ??= await draftId(db, events, call);
    await events.chatAccess({ user_id: owner.userId, event_id: binding.eventId });
  }
  const result = await evidence(db, call);
  const head = await active(db, call);
  if (head.eventId !== binding.eventId) deny();
  return { module, ...binding, ...result };
}
