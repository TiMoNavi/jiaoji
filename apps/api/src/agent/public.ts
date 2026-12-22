/**
 * agent 对其他模块开放的接口（13 第 4、5.3 节）。对话和消息只归 agent；
 * 拆进程后，核对原话用的数据改由 agent 放进工具调用信封。
 */
import { conversations, messages, type Db } from "@jiaoji/db";
import { and, desc, eq, isNull } from "drizzle-orm";

export type ConversationModule = typeof conversations.$inferSelect.module;

export function createConversations(db: Db) {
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
