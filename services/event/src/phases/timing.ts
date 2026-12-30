import type { EventPhase } from "@jiaoji/schema";

/** 首次确定活动时间时，按已有顺序分配现场时段。额外的会前、会后步骤仍由主办方切换。 */
export function placePhases(phases: EventPhase[], start?: string | null, end?: string | null) {
  if (!start || !end) return phases;
  const opens = Date.parse(start);
  const duration = Date.parse(end) - opens;
  const count = phases.filter((step) => step.period === "live").length;
  const instant = (index: number) =>
    new Date(opens + Math.floor((duration * index) / count)).toISOString();
  let index = 0;
  return phases.map((phase, position) => {
    if (phase.period === "before" && position === 0)
      return { ...phase, until: new Date(start).toISOString() };
    if (phase.period === "after" && position === phases.length - 1)
      return { ...phase, starts_at: new Date(end).toISOString() };
    if (phase.period !== "live") return phase;
    const starts_at = instant(index++);
    return { ...phase, starts_at, until: instant(index) };
  });
}
