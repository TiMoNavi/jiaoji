/** 对话读写归 agent；别的模块只认这个接口。 */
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
