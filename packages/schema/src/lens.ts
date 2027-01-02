/**
 * 镜头配置与活动档案。见 docs/design/02-skill-and-flow.md 第 2.2、3 节；11 第 2 节。
 *
 * 镜头配置归活动模块所有（是活动档案的一部分）；画像模块通过 profile.get_context /
 * EventRead.context 读取。内置的 4 份镜头起始配置在 ./lenses/*.json，由任务 22 打磨。
 */
import { PhasePeriod, PhaseLayout } from "./extension-contracts";
import { PhaseGuide, EventTemplateId } from "./phase-guide";
import { z } from "zod";
import { ContactAudience, EventKind, IsoDateTime, LensKind, TemplateId, Uuid } from "./common";

/** 镜头对某个积木的设置。积木类型可以是尚未注册的（例如 stack、team 属于 P2） */
export const LensBlockConfig = z
  .object({
    enabled: z.boolean().default(true),
    required: z.boolean().default(false),
    /** 栏目改名，例如 projects → “做过的东西” */
    title: z.string().max(40).optional(),
    /** 积木内部文案改名，例如 { resourcesLabel: "我能负责的部分" } */
    labels: z.record(z.string(), z.string().max(40)).optional(),
  })
  .meta({ id: "LensBlockConfig" });
export type LensBlockConfig = z.infer<typeof LensBlockConfig>;

/**
 * 覆盖清单项。语法：`<key>` 或 `<key>>=<n>`。
 * key 是积木类型（按事实条数计）或特殊项：headline（cover.headline）、now（about 中 kind=now）、photo。
 */
export const CHECKLIST_ITEM_PATTERN = /^([a-z][a-z_]*)(?:>=(\d{1,2}))?$/;
export const ChecklistItem = z
  .string()
  .regex(CHECKLIST_ITEM_PATTERN, "清单项格式：key 或 key>=n")
  .meta({ id: "ChecklistItem" });

export function parseChecklistItem(item: string): { key: string; min: number } {
  const m = CHECKLIST_ITEM_PATTERN.exec(item);
  if (!m) throw new Error(`清单项格式错误：${item}`);
  return { key: m[1]!, min: m[2] ? Number(m[2]) : 1 };
}

export const LensConfig = z
  .object({
    lens: LensKind,
    /** 语气说明，注入 Skill 上下文 */
    tone: z.string().max(200),
    blocks: z.record(z.string().regex(/^[a-z][a-z0-9_]*$/), LensBlockConfig),
    checklist: z.array(ChecklistItem).min(1).max(20),
    /** Skill 中的问题库文件，相对 skills/jiaoji-profile-builder/references/ */
    question_bank: z.string().max(120),
    default_layout: TemplateId,
    /** 积木的默认顺序（不在列表中的按注册顺序排在后面） */
    order: z.array(z.string()).optional(),
  })
  .meta({ id: "LensConfig", description: "画像镜头配置（02 第 3 节）" });
export type LensConfig = z.infer<typeof LensConfig>;
export type LensConfigInput = z.input<typeof LensConfig>;

/* ---------------------------------- 活动档案 ---------------------------------- */

export const EventPhase = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9_-]{0,30}$/),
    label: z.string().max(20),
    guide: PhaseGuide.optional(),
    period: PhasePeriod.optional(),
    layout: PhaseLayout.optional(),
    /** 这个时段推荐追求的目标，例如“组队” */
    goal: z.string().max(60),
    starts_at: IsoDateTime.optional(),
    until: IsoDateTime.optional(),
  })
  .meta({ id: "EventPhase" });
export type EventPhase = z.infer<typeof EventPhase>;

export const EventProfile = z
  .object({
    kind: EventKind,
    /** 目标人群的一句话描述 */
    audience: z.string().max(200),
    size: z.int().positive().max(5000),
    /** 老活动先保留原时段，主办方确认升级后才有生成方式。 */
    template_id: EventTemplateId.optional(),
    phase_source: z.enum(["default", "organizer"]).optional(),
    time_zone: z.string().max(80).optional(),
    phases: z.array(EventPhase).min(1).max(12),
    lens: LensConfig,
    match_goals: z.array(z.string().max(40)).max(10),
    /** 本场额外采集的字段，对应积木类型 */
    facets: z.array(z.string()).max(10).default([]),
    /** 联系方式建议默认值：只在用户首次设置时预选，不能覆盖用户的选择（07 第 3.2 节） */
    contact_defaults: z.record(z.string(), ContactAudience).default({}),
    version: z.int().positive(),
  })
  .meta({ id: "EventProfile", description: "活动档案（11 第 2 节）" });
export type EventProfile = z.infer<typeof EventProfile>;
export type EventProfileInput = z.input<typeof EventProfile>;

/** EventRead.context(event_id) 的返回值：画像模块从这里读镜头 */
export const EventContext = z
  .object({
    id: Uuid,
    title: z.string().max(80),
    description: z.string().max(2000),
    code: z.string().max(16).optional(),
    starts_at: IsoDateTime.optional(),
    ends_at: IsoDateTime.optional(),
    /** 活动地点，供活动内 AI 回答事实问题 */
    location: z.string().max(80).optional(),
    /** 活动当前已入场成员数，不含待审批申请 */
    registered_count: z.int().nonnegative().optional(),
    /** 当前时段 id */
    current_phase: z.string().optional(),
    phase_version: z.int().nonnegative().optional(),
    phase_gap: z.boolean().optional(),
    next_phase_at: IsoDateTime.optional(),
    profile: EventProfile,
  })
  .meta({ id: "EventContext" });
export type EventContext = z.infer<typeof EventContext>;
