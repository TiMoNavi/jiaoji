/** 各服务提供给对话服务的 AI 工具的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { ActivityKind } from "../activity";
import { IsoDateTime, Uuid } from "../common";
import { method, query } from "./common";

/** 仅在派发前由对话进程核实本人、会话和当前入场。不开给模型或浏览器。 */
export const ToolConversation = z.strictObject({
  module: z.enum(["event", "profile"]),
  eventId: Uuid.nullable(),
  admissionId: Uuid.nullable(),
  userTextCount: z.int().nonnegative(),
  userTexts: z.array(z.string()),
  latestUserAt: IsoDateTime.nullable(),
});
export type ToolConversation = z.infer<typeof ToolConversation>;

export const ToolOwner = z.object({
  userId: Uuid,
  conversationId: z.string(),
  turn: z.number().int(),
  /** 仅活动助手携带，取自服务端本轮核验过的活动，不从工具参数读取。 */
  eventId: Uuid.optional(),
  conversation: ToolConversation.optional(),
  /** 只由助手授权层逐次计算，不能从模型或浏览器请求复制。 */
  activitySources: z.array(ActivityKind).max(64).optional(),
});
export type ToolOwner = z.infer<typeof ToolOwner>;

/** 提供 AI 工具的服务都实现这一组；只有 agent 调用 */
export const TOOL_INTERNAL = {
  list: query(
    z.object({}),
    z.object({
      tools: z.array(
        z.object({
          namespace: z.string(),
          auditName: z.string().optional(),
          definition: z.looseObject({
            name: z.string(),
            description: z.string().optional(),
            inputSchema: z.looseObject({ type: z.literal("object") }),
          }),
        }),
      ),
    }),
  ),
  /** 要推给前端的指令随结果带回，由持有对话的一方推送 */
  call: method(
    z.object({ owner: ToolOwner, namespace: z.string(), name: z.string(), input: z.unknown() }),
    z.object({ output: z.unknown(), directives: z.array(z.unknown()) }),
    120_000,
  ),
};
