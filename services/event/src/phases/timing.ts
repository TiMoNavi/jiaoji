import type { EventPhase } from "@jiaoji/schema";

/** 只给起始配置分配时间。主办方的步骤增删、重排不经过这里。 */
export function placePhases(phases: EventPhase[], start?: string | null, end?: string | null) {
  if (!start || !end) return phases;
  const opens = Date.parse(start);
  const duration = Date.parse(end) - opens;
  const count = phases.filter((step) => step.period === "live").length;
  const instant = (index: number) =>
    new Date(opens + Math.floor((duration * index) / count)).toISOString();
  let index = 0;
  return phases.map((phase) => {
    if (phase.period === "before") return { ...phase, until: new Date(start).toISOString() };
    if (phase.period === "after") return { ...phase, starts_at: new Date(end).toISOString() };
    if (phase.period !== "live") return phase;
    const starts_at = instant(index++);
    return { ...phase, starts_at, until: instant(index) };
  });
}
