/**
 * agent 对其他模块开放的接口（13 第 4、5.3 节）。对话和消息只归 agent；
 * 拆进程后，核对原话用的数据改由 agent 放进工具调用信封。
 */
import { toolCalls, agentRuns } from "@jiaoji/db";
import { conversations, messages, type Db } from "@jiaoji/db";
import { and, desc, eq, isNull, inArray } from "drizzle-orm";
import type { AGENT_INTERNAL, InternalApi } from "@jiaoji/schema";

export type ConversationModule = "profile" | "event" | "people";

/** 其他模块用到的对话读写。agent 单独部署时换成经内部接口的实现 */
export interface Conversations {
  find(
    userId: string,
    id: string,
    module: ConversationModule,
  ): Promise<{ id: string; eventId: string | null } | null>;
  create(userId: string, module: ConversationModule, eventId: string): Promise<{ id: string }>;
  unbindEvent(eventId: string): Promise<void>;
  eventId(id: string): Promise<string | null>;
  bindEvent(id: string, eventId: string): Promise<string>;
  userTexts(id: string, limit?: number): Promise<string[]>;
  latestUserAt(id: string): Promise<Date | null>;
}

export function createConversations(db: Pick<Db, "select" | "insert" | "update">): Conversations {
  const own = (userId: string, id: string, module: ConversationModule) =>
    and(
      eq(conversations.id, id),
      eq(conversations.userId, userId),
      eq(conversations.module, module),
      isNull(conversations.deletedAt),
    );
  const userMessages = (conversationId: string) =>
    and(eq(messages.conversationId, conversationId), eq(messages.role, "user"));

  return {
    /** 本人的、指定模块的对话；不是则 null */
    async find(userId: string, id: string, module: ConversationModule) {
      const [row] = await db
        .select({ id: conversations.id, eventId: conversations.eventId })
        .from(conversations)
        .where(own(userId, id, module));
      return row ?? null;
    },
    async create(userId: string, module: ConversationModule, eventId: string) {
      const [row] = await db
        .insert(conversations)
        .values({ userId, eventId, module })
        .returning({ id: conversations.id });
      return row!;
    },
    /** 活动被删除后，相关对话解除绑定 */
    async unbindEvent(eventId: string) {
      await db
        .update(conversations)
        .set({ eventId: null })
        .where(eq(conversations.eventId, eventId));
    },
    async eventId(id: string): Promise<string | null> {
      const [row] = await db
        .select({ eventId: conversations.eventId })
        .from(conversations)
        .where(eq(conversations.id, id));
      return row?.eventId ?? null;
    },
    /** 给还没绑定活动的对话绑定一场；返回最终生效的活动（并发时以先写的为准） */
    async bindEvent(id: string, eventId: string): Promise<string> {
      const [linked] = await db
        .update(conversations)
        .set({ eventId })
        .where(and(eq(conversations.id, id), isNull(conversations.eventId)))
        .returning({ eventId: conversations.eventId });
      return linked?.eventId ?? (await this.eventId(id))!;
    },
    /** 本人在这场对话里说过的话，新的在前 */
    async userTexts(id: string, limit?: number): Promise<string[]> {
      const query = db
        .select({ content: messages.content })
        .from(messages)
        .where(userMessages(id))
        .orderBy(desc(messages.seq));
      const rows = await (limit ? query.limit(limit) : query);
      return rows.map((row) => row.content ?? "");
    },
    async latestUserAt(id: string): Promise<Date | null> {
      const [row] = await db
        .select({ at: messages.createdAt })
        .from(messages)
        .where(userMessages(id))
        .orderBy(desc(messages.seq))
        .limit(1);
      return row?.at ?? null;
    },
  };
}

export function createAgentApi(db: Db): InternalApi<typeof AGENT_INTERNAL> {
  const chats = createConversations(db);
  return {
    async find({ user_id, id, module }) {
      const row = await chats.find(user_id, id, module);
      return { conversation: row ? { id: row.id, event_id: row.eventId } : null };
    },
    create: ({ user_id, module, event_id }) => chats.create(user_id, module, event_id),
    eventId: async ({ id }) => ({ event_id: await chats.eventId(id) }),
    bindEvent: async ({ id, event_id }) => ({ event_id: await chats.bindEvent(id, event_id) }),
    async unbindEvent({ event_id }) {
      await chats.unbindEvent(event_id);
      return {};
    },
    userTexts: async ({ id, limit }) => ({ texts: await chats.userTexts(id, limit) }),
    latestUserAt: async ({ id }) => ({ at: await chats.latestUserAt(id) }),
  };
}

export function remoteConversations(api: InternalApi<typeof AGENT_INTERNAL>): Conversations {
  return {
    async find(userId, id, module) {
      const { conversation } = await api.find({ user_id: userId, id, module });
      return conversation ? { id: conversation.id, eventId: conversation.event_id } : null;
    },
    create: (userId, module, eventId) => api.create({ user_id: userId, module, event_id: eventId }),
    async unbindEvent(eventId) {
      await api.unbindEvent({ event_id: eventId });
    },
    eventId: async (id) => (await api.eventId({ id })).event_id,
    bindEvent: async (id, eventId) => (await api.bindEvent({ id, event_id: eventId })).event_id,
    userTexts: async (id, limit) => (await api.userTexts({ id, limit })).texts,
    latestUserAt: async (id) => (await api.latestUserAt({ id })).at,
  };
}

/** 删掉一个人的对话和工具调用记录。用量记录（agent_runs）留着记账，但对不回人。 */
export async function eraseConversations(db: Pick<Db, "select" | "delete">, userId: string) {
  const own = db
    .select({ id: conversations.id })
    .from(conversations)
    .where(eq(conversations.userId, userId));
  const runs = db
    .select({ id: agentRuns.runId })
    .from(agentRuns)
    .where(inArray(agentRuns.conversationId, own));
  await db.delete(toolCalls).where(inArray(toolCalls.runId, runs));
  await db.delete(messages).where(inArray(messages.conversationId, own));
  await db.delete(conversations).where(eq(conversations.userId, userId));
}
