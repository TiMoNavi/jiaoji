/**
 * 按活动类型套默认的活动档案（11 第 5.1 节）。主办方不用填它。
 */
import { BUILTIN_LENSES, EventProfile, eventTemplate } from "@jiaoji/schema";
import { placePhases } from "./phases/timing";
import type { EventTemplateId, EventKind } from "@jiaoji/schema";

const DEFAULT_SIZE = 200;

export function buildEventProfile(input: {
  kind: EventKind;
  template?: EventTemplateId;
  start?: string | null;
  end?: string | null;
  untimed?: boolean;
  audience: string;
  capacity: number | null;
  version: number;
}): EventProfile {
  const template = input.template ?? input.kind;
  const preset = eventTemplate(template);
  const live = preset.phases.find((item) => item.period === "live");
  const initial = input.untimed ? [live ?? preset.phases[0]!] : preset.phases;
  const phases = initial.map(({ id, label, goal, period, layout, guide }) => ({
    id,
    label,
    goal,
    period,
    layout,
    guide,
  }));
  return EventProfile.parse({
    kind: input.kind,
    audience: input.audience,
    size: input.capacity ?? DEFAULT_SIZE,
    phases: placePhases(phases, input.start, input.end),
    template_id: template,
    time_zone: "Asia/Shanghai",
    phase_source: "default",
    lens: BUILTIN_LENSES[preset.lens],
    match_goals: preset.matchGoals,
    facets: preset.facets,
    contact_defaults: { wechat_id: "connected" },
    version: input.version,
  });
}
