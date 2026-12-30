import { scheduleIssue, type EventPhase, type EventTemplateId } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";

export function validateSchedule(
  phases: EventPhase[],
  template: EventTemplateId,
  start: Date | null,
  end: Date | null,
  untimed = false,
  timePending = false,
) {
  const issue = scheduleIssue(phases, template, {
    starts_at: start?.toISOString() ?? null,
    ends_at: end?.toISOString() ?? null,
    untimed,
    time_pending: timePending,
  });
  if (issue) throw new AppError("validation_failed", issue);
}

function boundary(phase?: EventPhase) {
  return phase?.starts_at ? new Date(phase.starts_at) : null;
}

export function activeGap(phase: EventPhase, now: Date, ended: boolean, next: Date | null) {
  return (
    !!(phase.until && Date.parse(phase.until) <= now.getTime()) ||
    (ended && phase.period !== "after" && !!next)
  );
}

function scheduled(phases: EventPhase[], now: Date, end: Date | null) {
  const ended = !!end && now >= end;
  let active: EventPhase | undefined;
  let next = ended ? null : end;
  for (const phase of phases) {
    const start = boundary(phase);
    // 提前结束时，不再进入原本还没开始的现场步骤。定时回顾仍按原计划推进。
    if (ended && phase.period !== "after" && start && start >= end) continue;
    if (start && start > now) {
      if (!next || start < next) next = start;
      continue;
    }
    if (phase.period === "after" && end && !ended) continue;
    const recap = ended && phase.period === "after" && active?.period !== "after";
    if (!start && !phase.until && phase !== phases[0] && !recap) continue;
    active = phase;
  }
  const until = active?.until ? new Date(active.until) : null;
  // 空档沿用前一步，在它结束和下一步开始时分别刷新。
  if (until && until > now && (!next || until < next) && (!ended || active?.period === "after"))
    next = until;
  const gap = !!active && activeGap(active, now, ended, next);
  return { id: active?.id ?? null, gap, next };
}

/** 手动指定一直有效到恢复自动或全场结束。没有定时步骤时先停在第一步。 */
export function phaseAt(
  phases: EventPhase[],
  now: Date,
  manual: string | null,
  end = boundary(phases.find((phase) => phase.period === "after")),
) {
  if (!phases.length) throw new AppError("validation_failed", "请至少保留一个步骤");
  if (manual !== null && (!end || now < end)) {
    if (!phases.some((phase) => phase.id === manual))
      throw new AppError("validation_failed", "请从本场时段中选择");
    return { id: manual, gap: false, next: end };
  }
  return scheduled(phases, now, end);
}
