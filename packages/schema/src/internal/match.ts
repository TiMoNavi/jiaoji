/** 推荐（match）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { Uuid } from "../common";
import { method } from "./common";

export const MATCH_INTERNAL = {
  /** AI 的 match.* 和找人用的 ui.* 工具。要推给前端的指令随结果带回，由持有对话的一方推送 */
  tool: method(
    z.object({
      owner: z.object({ userId: Uuid, conversationId: z.string(), turn: z.number().int() }),
      name: z.string(),
      input: z.unknown(),
    }),
    z.object({ output: z.unknown(), directives: z.array(z.unknown()) }),
    120_000,
  ),
};
