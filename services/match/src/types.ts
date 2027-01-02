/**
 * 推荐：单向找人（D41，09 第 2 节）的内部类型。
 * 这些类型是流水线各步骤之间的约定；对外的 MCP 契约在 M2 迁入 packages/schema。
 */
import { z } from "zod";
import {
  eventTemplate,
  phaseAttributes,
  templatePhase,
  type EventContext,
  type EventPhase,
  type EventTemplateId,
  type FactRole,
} from "@jiaoji/schema";

/** 事实所属的积木。“来这场的目的”是待 00/20/22/30 落地的新积木（09 第 3.2 节） */
export const MOTIVE_BLOCK = "purpose";

/** 匹配卡中的一条事实。卡只含对本场成员可见、带 match_cite 的事实（09 第 3.1 节） */
export interface CardFact {
  id: string;
  role: FactRole;
  block: string;
  text: string;
}

export interface MatchCard {
  userId: string;
  eventId: string;
  facts: CardFact[];
}

/** 由当前活动的服务端快照投影。内部留活动编号和时段版本，提示词只选公共文字。 */
export interface MatchContext {
  eventId: string;
  template: EventTemplateId;
  title: string;
  description: string;
  audience: string;
  phase?: {
    id: string;
    label: string;
    goal: string;
    period?: EventPhase["period"];
    layout?: EventPhase["layout"];
  };
  phaseVersion: number;
  phaseGap: boolean;
}

export function matchContext(event: EventContext, fallbackEventId = ""): MatchContext {
  const profile = event.profile;
  const phase = event.phase_gap
    ? undefined
    : profile.phases.find((item) => item.id === event.current_phase);
  return {
    eventId: event.id || fallbackEventId,
    template: profile.template_id ?? profile.kind,
    title: event.title,
    description: event.description,
    audience: profile.audience,
    phase: phase && {
      id: phase.id,
      label: phase.label,
      goal: phase.goal,
      period: phase.period,
      layout: phase.layout,
    },
    phaseVersion: event.phase_version ?? profile.version,
    phaseGap: event.phase_gap ?? false,
  };
}

export function matchContextKey(context?: MatchContext) {
  if (!context) return undefined;
  const { eventId, template, phaseVersion, phaseGap, phase } = context;
  return JSON.stringify([
    eventId,
    template,
    phaseVersion,
    phaseGap,
    phase?.id,
    phase?.label,
    phase?.goal,
    ...(phase?.period || phase?.layout ? [phase.period, phase.layout] : []),
  ]);
}

/** 目标始终取本场设置，原来启用了证据偏好的活动按当前布局选择核验角度。 */
export function phaseFocus(context?: MatchContext) {
  if (!context?.phase || context.phaseGap || !eventTemplate(context.template).evidenceByLayout)
    return;
  const { template, phase } = context;
  if (!phase.layout && !phase.period && !templatePhase(template, phase.id)) return;
  const { period, layout } = phaseAttributes(template, phase);
  if (period !== "live") return;
  if (layout === "recruiting" || layout === "workshop" || layout === "showcase") return layout;
}

/** 模板可选择屏蔽采购线索，引用、提示词与展示使用同一声明。 */
export function omitCommercialIntent(context?: MatchContext) {
  return !!context && !!eventTemplate(context.template).omitCommercialIntent;
}

export interface ModelAccess {
  /** 线上基于实时活动传入。无时段的旧评测可以不传。 */
  context?: MatchContext;
  /** 调用方先取本场可用于推荐且可引用的事实。需要再次核验时按人和事实收紧。 */
  isCitable?: (fact: CardFact, card: MatchCard) => boolean;
}

/** 证据强度：提到 / 会 / 做过 / 专家 */
export const Level = z.number().int().min(0).max(3);
export type Level = z.infer<typeof Level>;

export const Intent = z.object({
  goal: z.string().min(1),
  /** 只作为已核验候选之间的排序提示，不能替代原话、硬条件或证据。 */
  requestScope: z.enum(["topic", "specific"]).optional().catch(undefined),
  /** 需要哪一种帮助：例如“做过同类项目的人”“能给反馈的人”；只用于召回的措辞 */
  helpKind: z.string().default(""),
  constraints: z.array(z.string()).default([]),
  layer: z.enum(["long_term", "event", "now"]).default("now"),
  /** 已认识、换一个等排除的用户 */
  exclude: z.array(z.string()).default([]),
});
export type Intent = z.infer<typeof Intent>;

/**
 * 一条判断标准：这次判断一个人合不合适，该看哪一件事。由模型根据需求写出，不是写死的维度。
 * must 必须满足；important 重要；nice 有更好。
 */
export const Importance = z.enum(["must", "important", "nice"]);
export type Importance = z.infer<typeof Importance>;
export interface Criterion {
  id: string;
  text: string;
  importance: Importance;
}

/**
 * 需求推理的结果：2–4 个“角度”，每个角度是一类值得认识的人（HyDE 描述）加上看这类人的判断标准。
 * 第一个角度是“直接满足需求的人”，其余是别的有价值的角度（互补、志同道合、能带你入门……），
 * 由模型按这次的需求决定，不是固定的几条通道。
 */
export interface Archetype {
  id: string;
  label: string;
  description: string;
  concepts: string[];
  criteria: Criterion[];
}

/** 模型对一项的判断：必须引用事实 ID */
export const Dimension = z.object({
  level: Level,
  facts: z.array(z.string()).default([]),
  /** 提问人自己的事实：判断标准涉及“和你互补、和你相似”时，要指出提问人的哪一点与对方呼应 */
  askerFacts: z.array(z.string()).default([]),
  claim: z.string().default(""),
  /** 等级 2 以上必须从引用的事实里逐字摘一小段原文，服务端复验；没有或对不上，降为 1 */
  quote: z.string().default(""),
});
export type Dimension = z.infer<typeof Dimension>;

/** 对一条判断标准的判断：level 表示资料对这一条的支撑程度（0 无依据 · 1 沾边或自述 · 2 有明确依据 · 3 具体且可核对） */
export const Fit = Dimension.extend({ criterion: z.string() });
export type Fit = z.infer<typeof Fit>;

const noDimension = { level: 0, facts: [], askerFacts: [], claim: "", quote: "" };

export const Judgment = z.object({
  candidate: z.string(),
  reasoning: z.string().default(""),
  fits: z.array(Fit).default([]),
  /**
   * 实力的可信度：0 没有 · 1 只有自述（项目介绍、自报数字、测试通过数、技能标签、自评）·
   * 2 有一项另外可核对的信号（有名称和级别的奖项、有单位名的任职实习、已发表、公开并被使用的作品）·
   * 3 多项互相独立的可核对信号（多个奖项、多个单位、多个可信项目）
   */
  credibility: Dimension.default(noDimension),
  opener: z.string().default(""),
  /** 候选对应的角度编号 */
  archetype: z.string().optional(),
});
export type Judgment = z.infer<typeof Judgment>;

export interface VerifiedDimension extends Dimension {
  /** 校验时被改动的原因；没有改动则为空 */
  downgraded?: string;
}
export interface VerifiedFit extends VerifiedDimension {
  criterion: string;
}

export interface Verified {
  candidate: string;
  reasoning: string;
  fits: VerifiedFit[];
  credibility: VerifiedDimension;
  opener: string;
  archetype?: string;
  /** 声明总数与通过数，用于“校验前通过率”指标 */
  claims: { total: number; passed: number };
}

/** 对判断标准的满足程度：direct 必须项都有明确依据；partial 必须项都至少沾边、且至少一半有明确依据；weak 其余 */
export type FitLevel = "direct" | "partial" | "weak";

export interface Pick {
  /** 只在服务内核验，防止换场或换时段后复用旧结果。 */
  contextKey?: string;
  userId: string;
  /** 来自哪个角度（Archetype.id） */
  angle: string;
  fit: FitLevel;
  score: number;
  verified: Verified;
}

/** 条目重要性的权重，以及实力可信度在总分里的占比（实力不是自己说了算，要看可信度，D48） */
export const IMPORTANCE_WEIGHT: Record<Importance, number> = { must: 3, important: 2, nice: 1 };
export const CREDIBILITY_SHARE = 0.25;
