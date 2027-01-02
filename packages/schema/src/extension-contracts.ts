import { z } from "zod";
import { Uuid } from "./common";
import { blockData, widgetIds } from "./generated/extensions/catalog";
export const PhaseLayout = z.enum(["welcome", "recruiting", "workshop", "showcase", "review"]);
export type PhaseLayout = z.infer<typeof PhaseLayout>;

export const WidgetInstance = z
  .strictObject({
    id: Uuid,
    kind: z.enum(widgetIds),
    source_id: Uuid.optional(),
    posting: z.enum(["members", "organizer"]).optional(),
    title: z.string().trim().min(1).max(30),
    open: z.boolean(),
  })
  .superRefine((instance, ctx) => {
    const definition: {
      integration?: { legacyId?: string; dependsOn?: string; posting?: boolean };
    } = blockData[instance.kind];
    if (instance.posting && !definition.integration?.posting)
      ctx.addIssue({ code: "custom", message: "该入口不接受发帖权限" });
    if (
      instance.source_id &&
      (!definition.integration?.dependsOn ||
        instance.id.toLowerCase() === instance.source_id.toLowerCase())
    )
      ctx.addIssue({ code: "custom", message: "请重新选择所属入口" });
    for (const kind of widgetIds) {
      const block: { integration?: { legacyId?: string } } = blockData[kind];
      if (kind !== instance.kind && instance.id.toLowerCase() === block.integration?.legacyId)
        ctx.addIssue({ code: "custom", message: "请勿使用其他入口的编号" });
    }
  });
export type WidgetInstance = z.infer<typeof WidgetInstance>;

/** period 只决定语义，id 是不透明的稳定标识。旧活动由原模板补语义。 */
export const PhasePeriod = z.enum(["before", "live", "after"]);
export type PhasePeriod = z.infer<typeof PhasePeriod>;
export const PhaseLimits = { min: 1, max: 12, maxSteps: 5 } as const;

export const CompetitionEntry = z.enum(["individual", "team", "either"]);
export type CompetitionEntry = z.infer<typeof CompetitionEntry>;

/** 缺省时按旧场的作品连接、评委与投票配置解释。 */
export const ContestSource = z.enum(["entries", "teams", "members", "manual"]);
export type ContestSource = z.infer<typeof ContestSource>;
export const ContestScoring = z.enum(["jury", "audience", "manual", "combined"]);
export type ContestScoring = z.infer<typeof ContestScoring>;

/** 只传失效范围，不能传成员、动作内容、表单值或权限快照。 */
export const LiveScope = z.enum(["event", "enrollment", "activity", "assistant", "notification"]);
export const LiveChange = z.discriminatedUnion("scope", [
  z.strictObject({ scope: z.literal("activity"), activity_id: Uuid }),
  z.strictObject({ scope: LiveScope.exclude(["activity"]) }),
]);
export type LiveChange = z.infer<typeof LiveChange>;

/** 活动内的开关，不改用户本人跨活动的画像与发布权限。 */
export const EventEntrances = z.strictObject({
  profile: z.boolean().optional(),
  people: z.boolean().optional(),
  widgets: z
    .array(WidgetInstance)
    .max(20)
    .refine((ws) => new Set(ws.map((w) => w.id.toLowerCase())).size === ws.length)
    .optional(),
  hidden: z.array(z.enum(widgetIds)).max(20).optional(),
  /** 最后一份已删除时，不再自动补原入口。关闭的入口仍可重新开放。 */
  removed: z.array(z.enum(widgetIds)).max(20).optional(),
  order: z
    .array(z.string().min(1).max(64))
    .max(64)
    .refine((xs) => new Set(xs).size === xs.length)
    .optional(),
});
export type EventEntrances = z.infer<typeof EventEntrances>;

/** 内部请求的最小证明。未设置的旧场沿用开启状态，不转发菜单、顺序或组件内容。 */
export const EventAccessFlags = EventEntrances.pick({ profile: true, people: true });
export type EventAccessFlags = z.infer<typeof EventAccessFlags>;
export function closedEntrances(value?: EventAccessFlags): { entrances?: EventAccessFlags } {
  const profile = value?.profile === false;
  const people = value?.people === false;
  if (!profile && !people) return {};
  return {
    entrances: { ...(profile ? { profile: false } : {}), ...(people ? { people: false } : {}) },
  };
}
