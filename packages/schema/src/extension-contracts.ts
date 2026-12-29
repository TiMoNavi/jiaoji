import { z } from "zod";
import { Uuid } from "./common";

/** period 只决定语义，id 是不透明的稳定标识。旧活动由原模板补语义。 */
export const PhasePeriod = z.enum(["before", "live", "after"]);
export type PhasePeriod = z.infer<typeof PhasePeriod>;
export const PhaseLimits = { min: 1, max: 12, maxSteps: 5 } as const;

/** 缺省时按旧场的作品连接、评委与投票配置解释。 */
export const ContestSource = z.enum(["entries", "teams", "members", "manual"]);
export type ContestSource = z.infer<typeof ContestSource>;
export const ContestScoring = z.enum(["jury", "audience", "manual", "combined"]);
export type ContestScoring = z.infer<typeof ContestScoring>;

/** 只传失效范围，不能传成员、动作内容、表单值或权限快照。 */
export const LiveScope = z.enum(["event", "enrollment", "activity", "assistant", "notification"]);
export const LiveChange = z.strictObject({ scope: LiveScope, activity_id: Uuid.optional() });
export type LiveChange = z.infer<typeof LiveChange>;

/** 活动内的开关，不改用户本人跨活动的画像与发布权限。 */
export const EventEntrances = z.strictObject({
  profile: z.boolean().optional(),
  people: z.boolean().optional(),
  order: z
    .array(z.string().min(1).max(64))
    .max(64)
    .refine((xs) => new Set(xs).size === xs.length)
    .optional(),
});
export type EventEntrances = z.infer<typeof EventEntrances>;
