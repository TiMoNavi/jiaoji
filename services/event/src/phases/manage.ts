import { isDeepStrictEqual } from "node:util";
import {
  eventTemplate,
  EventPhase,
  phaseAttributes,
  type SavePhaseSchedule,
  type SwitchEventPhase,
  type EventProfile,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { lockedRow, requireEditable, requireManager } from "../service/access";
import { endedAt } from "../service/presentation";
import { latestProfile, proposed, appendProfile } from "../service/profile";
import type { EventRow, Transaction } from "../service/types";
import type { EventRuntime } from "../service/runtime";
import { choice, settle } from "./advance";
import { countsOf } from "../service/members";
import { currentGuides } from "../guides";
import { scheduleView } from "./read";

type Edit = SavePhaseSchedule | SwitchEventPhase;

function requireLatest(row: EventRow, input: Edit, now: Date) {
  if (row.status === "published" && endedAt(row.info, now))
    throw new AppError("conflict", "活动已经结束，只能看回顾");
  if (input.revision !== row.phaseRevision)
    throw new AppError("conflict", "活动时段已更新，请刷新后重试");
}

function configured(
  row: EventRow,
  previous: EventProfile | undefined,
  input: SavePhaseSchedule,
): EventProfile {
  if (previous && !previous.phase_source && !input.confirm_upgrade) {
    throw new AppError("conflict", "保留了旧时段，请先预览并确认升级");
  }
  const { kind } = eventTemplate(input.template_id);
  if (row.templateId && input.template_id !== row.templateId)
    throw new AppError("conflict", "当前草稿已选定模板，请保留该模板再编辑时段");
  if (row.kind !== kind) throw new AppError("validation_failed", "请选择与活动类型一致的模板");
  const version = (previous?.version ?? 0) + 1;
  const fresh = proposed(row, version, input.template_id);
  // 整套模板可以直接拿来排期。图标只由模板提供，不能影响默认步骤的判定或进入活动档案。
  const phases = input.phases.map((phase) => EventPhase.parse(phase));
  const source = isDeepStrictEqual(fresh.phases, phases) ? "default" : "organizer";
  return {
    ...(previous ?? fresh),
    version,
    template_id: input.template_id,
    phase_source: source,
    time_zone: input.time_zone,
    phases,
  };
}

function activeStep(profile: EventProfile, id: string) {
  const template = profile.template_id ?? profile.kind;
  const index = profile.phases.findIndex((p) => p.id === id);
  const phase = currentGuides(template, profile.phases)[index];
  if (!phase) throw new AppError("conflict", "这一步正在进行，先进入别的步骤再删");
  return { index, phase: { ...phase, ...phaseAttributes(template, phase) } };
}

async function confirmImpact(
  runtime: EventRuntime,
  tx: Transaction,
  row: EventRow,
  input: SavePhaseSchedule,
  previous: EventProfile | undefined,
  profile: EventProfile,
  now: Date,
) {
  const current = row.activePhase;
  if (!current || !previous || row.status !== "published") return;
  const after = activeStep(profile, current);
  if (input.confirm_current === current) return;
  if (
    isDeepStrictEqual(activeStep(previous, current), after) &&
    previous.time_zone === profile.time_zone &&
    choice(row, profile, now, row.manualPhase).id === current
  )
    return;
  const { active } = await countsOf(runtime.signups, row.id, tx);
  throw new AppError("conflict", `这一步正在进行，保存会影响 ${active} 位参加者，请先确认`, {
    current_phase: current,
    affected_count: active,
  });
}

async function apply(
  runtime: EventRuntime,
  tx: Transaction,
  row: EventRow,
  input: Edit,
  now: Date,
) {
  const previous = await latestProfile(tx, row.id);
  if ("phases" in input) {
    const profile = configured(row, previous, input);
    await confirmImpact(runtime, tx, row, input, previous, profile, now);
    await appendProfile(tx, row, profile);
    const manual = row.info.untimed ? row.activePhase : row.manualPhase;
    const updated = await settle(tx, row, profile, now, { revised: true, manual });
    return scheduleView(updated, profile, now, true);
  }
  if (row.status !== "published" || !previous?.phase_source) {
    throw new AppError("conflict", "请先发布活动并确认步骤安排");
  }
  if (row.info.time_pending)
    throw new AppError("conflict", "时间待定，先确定活动时间或改为手动推进，再切换步骤");
  if (input.phase_id && !previous.phases.some((p) => p.id === input.phase_id)) {
    throw new AppError("validation_failed", "请从本场时段中选择");
  }
  const updated = await settle(tx, row, previous, now, { manual: input.phase_id });
  return scheduleView(updated, previous, now, true);
}

export async function editSchedule(runtime: EventRuntime, userId: string, id: string, input: Edit) {
  const result = await runtime.db.transaction(async (tx) => {
    const row = await lockedRow(tx, id);
    await requireManager(runtime.signups, userId, id, "manage", tx);
    requireEditable(row);
    const now = runtime.clock();
    if (row.nextPhaseAt && row.nextPhaseAt <= now) {
      const profile = await latestProfile(tx, id);
      if (profile) await settle(tx, row, profile, now);
      return null;
    }
    requireLatest(row, input, now);
    return apply(runtime, tx, row, input, now);
  });
  if (!result) throw new AppError("conflict", "刚刚切换了时段，请刷新后重试");
  return result;
}
