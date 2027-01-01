import { z } from "zod";
import { ActivityKind } from "./activity";
import { EventKind, LensKind } from "./common";
import { EventArtwork, JoinPolicy, PeopleVisibility, PostingRule } from "./event";
import { CompetitionEntry, PhaseLayout, PhaseLimits, PhasePeriod } from "./extension-contracts";
import { EventTemplateId, PhaseGuide } from "./phase-guide";
import { templateData, templateIds } from "./generated/extensions/catalog";

const line = z.string().trim().min(1);
const key = line.regex(/^[a-z][a-z0-9_-]{0,30}$/);
const step = z.strictObject({
  prop: z
    .string()
    .regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/)
    .optional(),
  id: key,
  label: line.max(20),
  goal: line.max(60),
  period: PhasePeriod,
  layout: PhaseLayout,
  guide: PhaseGuide.strict(),
  legacySteps: z
    .array(z.strictObject({ index: z.int().min(0).max(4), target: line, label: line }))
    .optional(),
  replaceLegacyButton: z.boolean().optional(),
  readOnlyFallback: PhaseGuide.shape.button.optional(),
});
const setup = z.strictObject({
  join: JoinPolicy,
  visibility: PeopleVisibility,
  posting: PostingRule,
  album: z.boolean(),
  roster: z.enum(["admit", "prefill", "none"]),
  needs_visibility: z.enum(["members", "private"]),
  method: z.literal("student_code").optional(),
});
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const creation = z.strictObject({
  artwork: EventArtwork.optional(),
  group: key,
  label: line.max(16),
  hint: line.max(40),
  example: line.max(40),
  order: z.int(),
  mark: z.enum(["circles", "cup", "screen", "columns", "cap", "plus"]),
  colors: z.tuple([color, color]),
  variant: line.max(16).optional(),
  competition: z.boolean().optional(),
});
export type CreationCard = z.infer<typeof creation>;
const links = z.record(line, ActivityKind);
const adjustment = z.strictObject({
  omit: z.literal(true).optional(),
  links: links.optional(),
  config: z.record(key, z.json()).optional(),
});
const stepPreset = z.strictObject({
  kind: ActivityKind,
  links: links.optional(),
  by_entry: z.partialRecord(CompetitionEntry, adjustment).optional(),
});
const shape = z.strictObject({
  creation: creation.optional(),
  id: EventTemplateId,
  default: z.literal(true).optional(),
  kind: EventKind,
  name: line.max(32),
  hint: line.max(200),
  order: z.int(),
  display: z.strictObject({ title: line, boards: line, prepare: line, visibility: line }),
  setup,
  initial: z.array(stepPreset).max(20),
  lens: LensKind,
  matchGoals: z.array(line.max(40)).max(10),
  facets: z.array(line).max(10),
  phases: z.array(step).min(PhaseLimits.min).max(PhaseLimits.max),
  /** 仅显式选择参赛方式的新场使用。旧场和已有引导不跟着重排。 */
  competitionPlan: z
    .strictObject({
      phases: z.array(step).min(PhaseLimits.min).max(PhaseLimits.max),
      matchGoals: z.array(line.max(40)).min(1).max(10),
    })
    .optional(),
  legacyNotes: z.record(key, line).optional(),
  sessionsRequired: z.boolean().optional(),
  evidenceByLayout: z.boolean().optional(),
  omitCommercialIntent: z.boolean().optional(),
});
export type StartingTemplate = z.infer<typeof shape>;
const entries = z.record(EventTemplateId, shape).parse(templateData);
// 步骤原样用于排期、与默认值比对及保存。美术信息只留在显示用的索引里。
const stepArt = new Map<string, string>();
for (const template of Object.values(entries)) {
  for (const phase of [...template.phases, ...(template.competitionPlan?.phases ?? [])]) {
    if (!phase.prop) continue;
    stepArt.set(`${template.id}/${phase.id}`, phase.prop);
    delete phase.prop;
  }
}
export function templateStepProp(id: EventTemplateId, phaseId: string) {
  return stepArt.get(`${id}/${phaseId}`);
}

export const startingTemplates = templateIds.map((id) => entries[id]);
const standard = startingTemplates.filter((entry) => entry.default);
if (standard.length !== 1) throw new Error("请选择唯一的默认活动类型");
export const defaultTemplateId: EventTemplateId = standard[0]!.id;
export const defaultEventKind: EventKind = standard[0]!.kind;

export function eventTemplate(id: EventTemplateId) {
  if (!Object.hasOwn(entries, id)) throw new Error("找不到活动的起始配置");
  return entries[id];
}

/** 新活动没有单独的美术说明时，沿用默认模板。已发布活动直接读自己的快照。 */
export function artworkFor(id?: EventTemplateId | null): EventArtwork {
  const own = id && Object.hasOwn(entries, id) ? entries[id].creation?.artwork : undefined;
  const artwork = own ?? entries[defaultTemplateId].creation?.artwork;
  if (!artwork) throw new Error("请为默认活动类型配置场景和颜色");
  return artwork;
}

/** 早期或未提供分组的扩展仍可独立选择。每组排序靠前的模板是默认项。 */
export function creationCard(template: StartingTemplate): CreationCard {
  return (
    template.creation ?? {
      group: template.id,
      label: template.name,
      hint: template.hint,
      example: template.name,
      order: template.order,
      mark: "plus",
      colors: ["#3d3a57", "#8a63f0"],
    }
  );
}

export function creationGroups(templates: readonly StartingTemplate[] = startingTemplates) {
  const groups = new Map<string, { card: CreationCard; templates: StartingTemplate[] }>();
  for (const item of [...templates].sort((a, b) => a.order - b.order)) {
    const card = creationCard(item);
    const group = groups.get(card.group) ?? { card, templates: [] as StartingTemplate[] };
    group.templates.push(item);
    groups.set(card.group, group);
  }
  return [...groups.values()].sort((a, b) => a.card.order - b.card.order);
}

/** 老场与旧调用没有参赛选择，保留原始连接。覆盖只在创建时使用。 */
export function initialBoards(
  template: Pick<StartingTemplate, "initial">,
  entry?: CompetitionEntry,
) {
  return template.initial.flatMap(({ kind, links, by_entry }) => {
    const change = entry && by_entry?.[entry];
    if (change?.omit) return [];
    return [structuredClone({ kind, links: change?.links ?? links, config: change?.config })];
  });
}

export function initialProgram(template: StartingTemplate, entry?: CompetitionEntry) {
  const { phases, matchGoals } = (entry && template.competitionPlan) || template;
  return { phases, matchGoals };
}

export function templateMap<T>(map: (item: StartingTemplate) => T) {
  return Object.fromEntries(startingTemplates.map((t) => [t.id, map(t)])) as Record<
    EventTemplateId,
    T
  >;
}
export function templatePhase(template: EventTemplateId, phaseId?: string | null) {
  return eventTemplate(template).phases.find((item) => item.id === phaseId);
}

/** 旧档案按它自己的模板补属性。主办方写过的属性优先，步骤编号不决定行为。 */
export function phaseAttributes(
  template: EventTemplateId,
  phase: { id: string; period?: z.infer<typeof PhasePeriod>; layout?: z.infer<typeof PhaseLayout> },
) {
  const preset = phase.period || phase.layout ? undefined : templatePhase(template, phase.id);
  const period = phase.period ?? preset?.period ?? "live";
  const layout =
    phase.layout ??
    preset?.layout ??
    (period === "after" ? "review" : period === "before" ? "welcome" : "workshop");
  return { period, layout };
}
