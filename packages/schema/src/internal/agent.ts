/** 对话（agent）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { Uuid } from "../common";
import { query } from "./common";

const ConversationModuleName = z.enum(["profile", "event", "people"]);

/** 入口仅核验头像所属访谈。创建、解绑和读取原话均留在对话进程。 */
export const AGENT_INTERNAL = {
  /** 本人的、指定模块的对话 */
  find: query(
    z.object({ user_id: Uuid, id: Uuid, module: ConversationModuleName }),
    z.object({ conversation: z.object({ id: Uuid, event_id: Uuid.nullable() }).nullable() }),
  ),
};
