/** 主办方配置本场助手用的接口类型（17 第 5 节）。 */
import { z } from "zod";
import { Uuid } from "./common";

/** 系统自带的助手模板 */
export const AssistantPreset = z.enum(["people"]);
export type AssistantPreset = z.infer<typeof AssistantPreset>;

export const SaveAssistant = z.object({
  name: z.string().trim().min(1).max(20),
  /** 补充说明：语气和本场情况。不能改变平台规则，也不能放宽能力 */
  instructions: z.string().trim().max(500),
  capabilities: z.array(z.string().max(60)).max(50),
  enabled: z.boolean(),
  /** 打开编辑页时看到的版本；0 表示还在用默认配置 */
  version: z.int().min(0),
});
export type SaveAssistant = z.infer<typeof SaveAssistant>;

export const AssistantConfig = SaveAssistant.extend({
  preset: AssistantPreset,
  audience: z.enum(["member", "organizer"]),
});
export type AssistantConfig = z.infer<typeof AssistantConfig>;

export const EventAssistants = z.object({
  event_id: Uuid,
  assistants: z.array(AssistantConfig),
  /** 能勾选的能力。available 为 false 表示这个环境没有部署提供它的服务 */
  capabilities: z.array(
    z.object({
      name: z.string(),
      label: z.string(),
      description: z.string(),
      audience: z.enum(["member", "organizer"]),
      effect: z.enum(["read", "draft"]),
      available: z.boolean(),
    }),
  ),
});
export type EventAssistants = z.infer<typeof EventAssistants>;
