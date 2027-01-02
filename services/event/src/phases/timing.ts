import type { EventPhase } from "@jiaoji/schema";

/** 首段和回顾均只有一个边界。没有专门设置时，现场三段均分可用时间。 */
export function placePhases(phases: EventPhase[], start?: string | null, end?: string | null) {
  if (!start || !end) return phases;
  const opens = Date.parse(start);
  const duration = Date.parse(end) - opens;
  const instant = (n: number) => new Date(opens + Math.floor((duration * n) / 3)).toISOString();
  return phases.map((item, index) => ({
    ...item,
    ...(index > 0 ? { starts_at: instant(index - 1) } : {}),
    ...(index < 4 ? { until: instant(index) } : {}),
  }));
}
