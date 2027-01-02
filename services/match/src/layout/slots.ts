import {
  DiscoveryActivityCard,
  phaseAttributes,
  templatePhase,
  type EventContext,
  type PhaseLayout,
} from "@jiaoji/schema";

const [group, work] = DiscoveryActivityCard.options;
const collaboration = group.shape.kind.value;
const contribution = work.shape.kind.value;
const kinds = ["person", collaboration, contribution, "program"] as const;
type Slot = (typeof kinds)[number];

function proportions(person: number, groups: number, works: number, program: number) {
  return { person, [collaboration]: groups, [contribution]: works, program };
}
const weights = {
  welcome: proportions(7, 1, 0, 2),
  recruiting: proportions(4, 5, 0, 1),
  workshop: proportions(5, 1, 2, 2),
  showcase: proportions(4, 0, 5, 1),
  review: proportions(7, 0, 3, 0),
} satisfies Record<PhaseLayout, Record<Slot, number>>;

export const pageSize = 10;

/** 活动已经处理手动切换和间隙。旧场由原配置补布局，未匹配的历史时段沿用交流页。 */
export function layoutOf(event: EventContext, ended: boolean): PhaseLayout {
  if (ended) return "review";
  const profile = event.profile;
  const template = profile.template_id ?? profile.kind;
  const phase = profile.phases.find((p) => p.id === event.current_phase);
  if (!phase?.layout && !phase?.period)
    return templatePhase(template, event.current_phase)?.layout ?? "welcome";
  const { period, layout } = phaseAttributes(template, phase);
  return period === "after" ? "review" : layout;
}

// 每步取距离应得份额最远的一类。整批十张符合比例，短批次仍然交错显示。
export function slots(layout: PhaseLayout, limit: number) {
  const shares = weights[layout];
  const deficit = proportions(0, 0, 0, 0);
  const result: Slot[] = [];
  for (let index = 0; index < limit; index++) {
    let highest: Slot = "person";
    for (const kind of kinds) {
      deficit[kind] += shares[kind];
      if (deficit[kind] > deficit[highest]) highest = kind;
    }
    deficit[highest] -= pageSize;
    result.push(highest);
  }
  return result;
}
