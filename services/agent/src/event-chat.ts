import { EVENT_CHAT_INTERNAL, type InternalApi } from "@jiaoji/schema";
import {
  AppError,
  httpGuards,
  jsonBody,
  uuidParam,
  type ApiModule,
  type Conversations,
} from "@jiaoji/server";
import { bodyLimit } from "hono/body-limit";
import type { Authenticate } from "./conversations";

type EventChats = Pick<Conversations, "find" | "create">;
export type EventChatApi = InternalApi<typeof EVENT_CHAT_INTERNAL>;
const review = EVENT_CHAT_INTERNAL.chat.input.shape.decision.unwrap();
const limit = bodyLimit({
  maxSize: 64 * 1024,
  onError: () => {
    throw new AppError("payload_too_large", "内容太长了");
  },
});

async function readChat(
  chats: EventChats,
  events: EventChatApi,
  user_id: string,
  conversation_id: string,
  requested?: string,
  decision?: { id: string; apply: boolean },
) {
  const row = await chats.find(user_id, conversation_id, "event");
  if (requested && row?.eventId !== requested) throw new AppError("not_found", "活动不存在");
  if (!row?.eventId) throw new AppError("not_found", "这场对话还没有开始起草活动");
  const event = await events.chat({ user_id, event_id: row.eventId, conversation_id, decision });
  if (event.id !== row.eventId) throw new AppError("not_found", "活动不存在");
  return event;
}

/** 入口地址与原办活动页面一致。对话归属由本进程核对，活动管理权由活动进程核对。 */
export function eventChatRoutes(
  chats: EventChats,
  events: EventChatApi,
  authenticate: Authenticate,
  origin: string,
): ApiModule {
  const { signedIn, writer } = httpGuards(authenticate, origin, { sameHost: true });
  return (api) => {
    api.get("/events/by-conversation/:conversationId", limit, async (c) => {
      c.header("Cache-Control", "no-store");
      const userId = await signedIn(c);
      const id = uuidParam(c, "conversationId", "对话不存在");
      return c.json(await readChat(chats, events, userId, id));
    });
    api.post("/events/:id/conversation", limit, async (c) => {
      c.header("Cache-Control", "no-store");
      const user_id = await writer(c);
      const event_id = uuidParam(c, "id", "活动不存在");
      await events.chatAccess({ user_id, event_id });
      return c.json(await chats.create(user_id, "event", event_id));
    });
    api.post("/events/:id/conversation/:conversationId/review", limit, async (c) => {
      c.header("Cache-Control", "no-store");
      const userId = await writer(c);
      const decision = await jsonBody(c, review);
      const event = uuidParam(c, "id", "活动不存在");
      const id = uuidParam(c, "conversationId");
      return c.json(await readChat(chats, events, userId, id, event, decision));
    });
  };
}
