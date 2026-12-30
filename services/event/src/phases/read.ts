import { memberCan } from "@jiaoji/policy";
import {
  ActivityKind,
  eventTemplate,
  templatePhase,
  phaseAttributes,
  PhaseSchedule,
  type EventProfile,
  type PhaseGuide,
} from "@jiaoji/schema";
import type { EventRow } from "../service/types";
import type { EventRuntime } from "../service/runtime";
import { notFound } from "../service/access";
import { proposed } from "../service/profile";
import { endedAt } from "../service/presentation";
import { memberOf } from "../service/members";
import { currentSchedule } from "./advance";
import { activeGap } from "./clock";
import { currentGuides } from "../guides";

export function gapAt(row: EventRow, profile: EventProfile, now: Date) {
  if (!row.activePhase || row.manualPhase) return false;
  const active = profile.phases.find((p) => p.id === row.activePhase);
  if (!active) return false;
  const step = { ...active, ...phaseAttributes(profile.template_id ?? profile.kind, active) };
  return activeGap(step, now, endedAt(row.info, now), row.nextPhaseAt);
}

function upgrade(row: EventRow, profile: EventProfile) {
  const draft = proposed(row, profile.version + 1, profile.template_id);
  const original = currentGuides(profile.template_id ?? profile.kind, profile.phases);
  return draft.phases.map((p) => {
    const old = original.find((item) => p.id === item.id);
    if (!old) return p;
    return {
      ...p,
      label: p.period === "after" ? p.label : old.label.trim() || p.label,
      goal: old.goal.trim() || p.goal,
      guide: old.guide ?? p.guide,
    };
  });
}

/** 具体入口由活动主页按可见实例拼装。时段接口只复用模板的通用提示，不能带出实例名称和编号。 */
function referencesActivity(plan: EventProfile, stepId: string, guide: PhaseGuide) {
  const prompts = [guide.button, ...guide.steps];
  if (guide.focus_ids?.length || prompts.some((item) => item.activity_id)) return true;
  // 已发布的普通场换类型后沿用原来的默认步骤，不能按新模板把旧版通用提示当作自定义名称。
  if (plan.phase_source === "default") return false;
  const preset = templatePhase(plan.template_id ?? plan.kind, stepId)?.guide;
  const actions = preset ? [preset.button, ...preset.steps] : [];
  return (
    prompts.some(
      ({ target, label }) =>
        ActivityKind.safeParse(target).success &&
        !actions.some((item) => item.target === target && item.label === label),
    ) ||
    guide.focus.some(
      (target) => ActivityKind.safeParse(target).success && !preset?.focus.includes(target),
    )
  );
}

// 参加者直接查看时段也不能拿到已关闭的主按钮、跳转或找人目标。管理者保留完整编辑稿。
function visibleSteps(row: EventRow, plan: EventProfile, manager: boolean) {
  const phases = plan.phase_source
    ? currentGuides(plan.template_id ?? plan.kind, plan.phases)
    : plan.phases;
  if (manager) return phases;
  const flags = row.settings.entrances;
  const hidden = ({ target }: PhaseGuide["button"]) =>
    (target === "profile" && flags?.profile === false) ||
    (target === "recommend" && flags?.people === false);
  return phases.map((phase) => {
    const shown = { ...phase };
    if (flags?.people === false) shown.goal = "";
    const guide = shown.guide;
    if (
      guide &&
      (hidden(guide.button) ||
        guide.steps.some(hidden) ||
        referencesActivity(plan, phase.id, guide))
    )
      delete shown.guide;
    return shown;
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
  const ended =
    row.status === "cancelled" || (row.status === "published" && endedAt(row.info, now));
  const preview = legacy && manager && !ended;
  const notes = eventTemplate(template).legacyNotes;
  const note =
    preview &&
    plan.phases
      .map((p) => (notes && Object.hasOwn(notes, p.id) ? notes[p.id] : undefined))
      .find(Boolean);
  return PhaseSchedule.parse({
    event_id: row.id,
    revision: row.phaseRevision,
    profile_version: saved?.version ?? 0,
    template_id: template,
    time_zone: plan.time_zone ?? "Asia/Shanghai",
    phases: visibleSteps(row, plan, manager),
    legacy,
    ended,
    current_phase: row.activePhase,
    manual_phase: row.manualPhase,
    next_at: row.nextPhaseAt?.toISOString() ?? null,
    in_gap: gapAt(row, plan, now),
    ...(preview ? { upgrade_preview: currentGuides(template, upgrade(row, plan)) } : {}),
    ...(note ? { upgrade_note: note } : {}),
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
