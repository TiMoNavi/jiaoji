import type { EventPhase, EventTemplateId } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { phaseKeys } from "../defaults";

function invalid(message: string): never {
  throw new AppError("validation_failed", message);
}

export function validateSchedule(
  phases: EventPhase[],
  template: EventTemplateId,
  start: Date,
  end: Date,
) {
  const keys = phaseKeys(template);
  if (phases.length !== keys.length || phases.some((p, i) => p.id !== keys[i])) {
    invalid("请保留这套模板的五个时段和原顺序");
  }
  const first = phases[0]!,
    last = phases[4]!;
  if (
    first.starts_at ||
    last.until ||
    Date.parse(first.until ?? "") !== start.getTime() ||
    Date.parse(phases[1]!.starts_at ?? "") !== start.getTime() ||
    Date.parse(last.starts_at ?? "") !== end.getTime()
  ) {
    invalid("报名截至开场，回顾从活动结束开始。请按活动时间调整时段");
  }
  let previous = start.getTime();
  for (const phase of phases.slice(1, 4)) {
    const from = Date.parse(phase.starts_at ?? "");
    const to = Date.parse(phase.until ?? "");
    if (!(from >= previous && to > from && to <= end.getTime())) {
      invalid("请给现场三段填写先后有序、互不重叠的起止时间");
    }
    previous = to;
  }
}

export function phaseAt(phases: EventPhase[], now: Date, manual: string | null) {
  const endedAt = new Date(phases[4]!.starts_at!);
  if (now >= endedAt) return { id: "after", gap: false, next: null };
  if (manual !== null) {
    if (!phases.some((p) => p.id === manual)) invalid("请从本场时段中选择");
    return { id: manual, gap: false, next: endedAt };
  }
  const nextIndex = phases.findIndex((p) => p.starts_at && Date.parse(p.starts_at) > now.getTime());
  const active = phases[nextIndex - 1]!;
  const ends = new Date(active.until!);
  const gap = now >= ends;
  // 间隙沿用上一段，空档开始时仍需刷新倒计时和现场环节。
  return { id: active.id, gap, next: gap ? new Date(phases[nextIndex]!.starts_at!) : ends };
}
