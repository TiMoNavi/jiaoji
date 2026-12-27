import { memberCan } from "@jiaoji/policy";
import { PhaseSchedule, type EventProfile } from "@jiaoji/schema";
import type { EventRow } from "../service/types";
import type { EventRuntime } from "../service/runtime";
import { notFound } from "../service/access";
import { proposed } from "../service/profile";
import { endedAt } from "../service/presentation";
import { memberOf } from "../service/members";
import { currentSchedule } from "./advance";
import { currentGuides } from "../guides";

export function gapAt(row: EventRow, profile: EventProfile, now: Date) {
  if (!row.activePhase || row.manualPhase || endedAt(row.info, now)) return false;
  const until = profile.phases.find((p) => p.id === row.activePhase)?.until;
  return !!until && Date.parse(until) <= now.getTime();
}

function upgrade(row: EventRow, profile: EventProfile) {
  const draft = proposed(row, profile.version + 1, profile.template_id);
  // 复用旧键的内容。旧会议的晚宴仍在原档，预览明确说明合入交流段。
  return draft.phases.map((p) => {
    const old = profile.phases.find((item) => p.id === item.id);
    if (!old) return p;
    return {
      ...p,
      label: p.id === "after" ? p.label : old.label.trim() || p.label,
      goal: old.goal.trim() || p.goal,
      guide: old.guide ?? p.guide,
    };
  });
}

export function scheduleView(
  row: EventRow,
  saved: EventProfile | null,
  now: Date,
  manager: boolean,
) {
  const plan = saved ?? proposed(row, 1);
  const template = plan.template_id ?? plan.kind;
  const legacy = !!saved && !plan.phase_source;
  const ended = row.status === "published" && endedAt(row.info, now);
  const preview = legacy && manager && !ended;
  return PhaseSchedule.parse({
    event_id: row.id,
    revision: row.phaseRevision,
    profile_version: saved?.version ?? 0,
    template_id: template,
    time_zone: plan.time_zone ?? "Asia/Shanghai",
    phases: legacy ? plan.phases : currentGuides(template, plan.phases),
    legacy,
    ended,
    current_phase: row.activePhase,
    manual_phase: row.manualPhase,
    next_at: row.nextPhaseAt?.toISOString() ?? null,
    in_gap: gapAt(row, plan, now),
    ...(preview ? { upgrade_preview: currentGuides(template, upgrade(row, plan)) } : {}),
    ...(preview && plan.phases.some((p) => p.id === "dinner")
      ? { upgrade_note: "晚宴归入交流段，请核对新时间。旧档案和原日程仍会保留。" }
      : {}),
  });
}

export async function readSchedule(runtime: EventRuntime, userId: string, id: string) {
  const member = await memberOf(runtime.signups, id, userId);
  const manager = memberCan(member, "manage");
  if (!manager && member?.state !== "active") throw notFound();
  const data = await currentSchedule(runtime.db, id, runtime.clock);
  if (!data || (!manager && data.row.status !== "published")) throw notFound();
  return scheduleView(data.row, data.profile, data.now, manager);
}
