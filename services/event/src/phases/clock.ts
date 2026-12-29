import { scheduleIssue, type EventPhase, type EventTemplateId } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";

export function validateSchedule(
  phases: EventPhase[],
  template: EventTemplateId,
  start: Date | null,
  end: Date | null,
  untimed = false,
) {
  const issue = scheduleIssue(phases, template, {
    starts_at: start?.toISOString() ?? null,
    ends_at: end?.toISOString() ?? null,
    untimed,
  });
  if (issue) throw new AppError("validation_failed", issue);
}

function boundary(phase?: EventPhase) {
  return phase?.starts_at ? new Date(phase.starts_at) : null;
}

/** 手动指定一直有效到恢复自动或全场结束。没有定时步骤时先停在第一步。 */
export function phaseAt(
  phases: EventPhase[],
  now: Date,
  manual: string | null,
  end = boundary(phases.find((phase) => phase.period === "after")),
) {
  const first = phases[0];
  if (!first) throw new AppError("validation_failed", "请至少保留一个步骤");
  if (end && now >= end) {
    const final = phases.find((phase) => phase.period === "after") ?? phases.at(-1)!;
    return { id: final.id, gap: false, next: null };
  }
  if (manual !== null) {
    if (!phases.some((phase) => phase.id === manual))
      throw new AppError("validation_failed", "请从本场时段中选择");
    return { id: manual, gap: false, next: end };
  }

  let active = first;
  let next = end;
  for (const phase of phases) {
    const start = boundary(phase);
    if (!start) continue;
    if (start <= now) active = phase;
    else if (!next || start < next) next = start;
  }
  const until = active.until ? new Date(active.until) : null;
  // 空档沿用前一步，仍要在它结束时更新倒计时。
  if (until && until > now && (!next || until < next)) next = until;
  return { id: active.id, gap: !!until && until <= now, next };
}
