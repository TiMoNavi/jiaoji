import { EventPhase } from "./lens";
import { PhaseLimits } from "./extension-contracts";
import { phaseAttributes } from "./templates";
import type { EventTemplateId } from "./phase-guide";
import { pendingTimeConflict, type EventInfo } from "./event";

type EventDates = Pick<EventInfo, "starts_at" | "ends_at" | "untimed" | "time_pending">;

function timingIssue(phase: EventPhase, template: EventTemplateId, dates: EventDates) {
  if (!phase.starts_at && !phase.until) return;
  if (dates.time_pending) return "活动时间待定，请先清空步骤的时间。";
  if (dates.untimed) return "这场活动由你手动推进，请清空步骤的时间。";
  const { period } = phaseAttributes(template, phase);
  if ((!phase.starts_at && period !== "before") || (!phase.until && period !== "after"))
    return "请补齐起止时间，或都留空，改为手动切换。";
  const start = phase.starts_at ? Date.parse(phase.starts_at) : -Infinity;
  const end = phase.until ? Date.parse(phase.until) : Infinity;
  if (!(start < end)) return "结束时间要晚于开始时间。";
  const opens = Date.parse(dates.starts_at ?? "");
  const closes = Date.parse(dates.ends_at ?? "");
  if (period === "before" && end > opens) return "活动前的步骤最晚在开场时结束。";
  if (period === "after" && start < closes) return "活动后的步骤最早在活动结束时开始。";
  if (period === "live" && (start < opens || end > closes)) return "请把现场步骤安排在活动时间内。";
}

/** 没有时间的步骤只由主办方切入，保留排序，不参与时间交叠判断。 */
export function scheduleIssue(
  phases: readonly EventPhase[],
  template: EventTemplateId,
  dates: EventDates,
) {
  if (phases.length < PhaseLimits.min || phases.length > PhaseLimits.max)
    return `请安排 ${PhaseLimits.min} 到 ${PhaseLimits.max} 个步骤。`;
  if (pendingTimeConflict(dates)) return "时间待定不能同时填写起止时间或选择手动推进。";
  if (!dates.untimed && !dates.time_pending && (!dates.starts_at || !dates.ends_at))
    return "请先填写活动起止时间，或在活动资料里勾选不设时间。";
  let previous = -Infinity;
  const seen = new Set<string>();
  for (const phase of phases) {
    if (!EventPhase.shape.id.safeParse(phase.id).success || seen.has(phase.id))
      return "步骤编号有误或重复，请重新读取时段。";
    seen.add(phase.id);
    const issue = timingIssue(phase, template, dates);
    if (issue) return `“${phase.label}”${issue}`;
    if (!phase.starts_at && !phase.until) continue;
    const start = phase.starts_at ? Date.parse(phase.starts_at) : -Infinity;
    if (start < previous) return `“${phase.label}”时间比前面的步骤早，记得改。请避免重叠。`;
    previous = phase.until ? Date.parse(phase.until) : Infinity;
  }
}
