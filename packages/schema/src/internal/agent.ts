/** 对话（agent）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { Uuid } from "../common";
import { Done, method, query } from "./common";

const ConversationModuleName = z.enum(["profile", "event", "people"]);

const Maybe = z.object({ event_id: Uuid.nullable() });

/** 对话和消息归 agent；别的服务要用时走这里 */
export const AGENT_INTERNAL = {
  /** 本人的、指定模块的对话 */
  find: query(
    z.object({ user_id: Uuid, id: Uuid, module: ConversationModuleName }),
    z.object({ conversation: z.object({ id: Uuid, event_id: Uuid.nullable() }).nullable() }),
  ),
  create: method(
    z.object({ user_id: Uuid, module: ConversationModuleName, event_id: Uuid }),
    z.object({ id: Uuid }),
  ),
  eventId: query(z.object({ id: Uuid }), Maybe),
  /** 只绑还没绑定的对话；返回最终生效的活动 */
  bindEvent: method(z.object({ id: Uuid, event_id: Uuid }), z.object({ event_id: Uuid })),
  unbindEvent: method(z.object({ event_id: Uuid }), Done),
  /** 本人在这场对话里说过的话（已遮蔽联系方式），新的在前 */
  userTexts: query(
    z.object({ id: Uuid, limit: z.number().int().positive().optional() }),
    z.object({ texts: z.array(z.string()) }),
  ),
  latestUserAt: query(z.object({ id: Uuid }), z.object({ at: z.coerce.date().nullable() })),
};
