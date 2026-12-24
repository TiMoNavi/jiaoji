/** 助手配置和授权（assistant）的内部接口。只有对话服务调用。 */
import { z } from "zod";
import { AssistantPreset } from "../assistant";
import { Uuid } from "../common";
import { method, query } from "./common";
import { ToolOwner } from "./tool";

/** 本轮用哪个助手、在哪一场活动里 */
export const AssistantBinding = z.object({
  /** 主办方改过配置的是助手编号；没改过的是 `preset:<模板>` */
  ref: z.string().max(80),
  event_id: Uuid.nullable(),
});
export type AssistantBinding = z.infer<typeof AssistantBinding>;

export const ResolvedAssistant = AssistantBinding.extend({
  enabled: z.boolean(),
  /** 主办方改过配置：要用它自己的 Agent，不能用公共的那一个 */
  customized: z.boolean(),
  name: z.string(),
  /** 平台规则在前，主办方的补充说明在后 */
  instructions: z.string(),
  skill: z.string().nullable(),
  /** 可用的工具（契约名） */
  tools: z.array(z.string()),
});
export type ResolvedAssistant = z.infer<typeof ResolvedAssistant>;

export const ASSISTANT_INTERNAL = {
  /** 开始一轮前：这个人该用哪份配置 */
  resolve: query(
    z.object({ user_id: Uuid, preset: AssistantPreset }),
    z.object({ assistant: ResolvedAssistant }),
  ),
  /** 检查授权后转给提供工具的服务。denied 不为空表示没有执行 */
  call: method(
    AssistantBinding.extend({
      owner: ToolOwner,
      namespace: z.string(),
      name: z.string(),
      input: z.unknown(),
    }),
    z.object({
      denied: z.string().nullable(),
      output: z.unknown(),
      directives: z.array(z.unknown()),
    }),
    // 比它转发的那一跳（120 秒）稍长，超时由里面那一跳先报
    125_000,
  ),
};
