/** 助手配置和授权（assistant）的内部接口。供对话服务和活动首页核验权限。 */
import { z } from "zod";
import { AssistantPreset } from "../assistant";
import { Uuid } from "../common";
import { method, query } from "./common";
import { ToolOwner } from "./tool";

/** 同一预设可用于普通活动查询，不能借此入口找人。旧会话按找人处理。 */
const Purpose = z.enum(["people", "activity"]);

/** 本轮用哪个助手、在哪一场活动里 */
export const AssistantBinding = z.object({
  /** 主办方改过配置的是助手编号；没改过的是 `preset:<模板>` */
  ref: z.string().max(80),
  event_id: Uuid.nullable(),
  purpose: Purpose.optional(),
  /** 指定的活动由服务端核对，后续委派不能回退到默认场。 */
  selected_event: z.literal(true).optional(),
  /** 配置、可用工具或本次入场发生变化时，旧授权不得继续使用。 */
  revision: z.string().optional(),
});
export type AssistantBinding = z.infer<typeof AssistantBinding>;

export const ResolvedAssistant = AssistantBinding.extend({
  enabled: z.boolean(),
  /** 空白或旧会话不得据此猜测能否复看。 */
  reviewable: z.boolean().optional(),
  denied: z.string().optional(),
  /** 配置或可用工具与公共模板不同，要用本场自己的 Agent。 */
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
  /** 默认只判断本场对话找人。首页可同时查询普通问答，不调用模型或工具。 */
  matchEnabled: query(
    z.strictObject({
      event_id: Uuid,
      user_id: Uuid,
      include_activity: z.literal(true).optional(),
      selected_event: z.literal(true).optional(),
    }),
    z.strictObject({
      enabled: z.boolean(),
      activity: z.boolean().optional(),
      /** 已核验的本场成员未发布时，除画像外是否满足对话找人条件。不能用于授权。 */
      people_enabled: z.boolean().optional(),
    }),
  ),
  /** 开始一轮前：这个人该用哪份配置 */
  resolve: query(
    z.object({
      user_id: Uuid,
      preset: AssistantPreset,
      purpose: Purpose.optional(),
      event_id: Uuid.optional(),
    }),
    z.object({ assistant: ResolvedAssistant }),
  ),
  /** 执行前和交还结果前分别检查权限。denied 不为空时不交付工具内容。 */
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
