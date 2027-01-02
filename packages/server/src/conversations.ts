/** 对话读写归 agent；别的模块只认这个接口。 */

export type ConversationModule = "profile" | "event" | "people";

/** 对话进程本地公开函数。其他模块不能借它读取历史原话 */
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
