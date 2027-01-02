import { isDeepStrictEqual } from "node:util";
import type { SavePhaseSchedule, SwitchEventPhase, EventProfile } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { lockedRow, requireManager } from "../service/access";
import { endedAt } from "../service/presentation";
import { latestProfile, proposed, appendProfile } from "../service/profile";
import type { EventRow, Transaction } from "../service/types";
import type { EventRuntime } from "../service/runtime";
import { settle } from "./advance";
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
  const kind = input.template_id === "academy" ? "custom" : input.template_id;
  if (row.templateId && input.template_id !== row.templateId)
    throw new AppError("conflict", "当前草稿已选定模板，请保留该模板再编辑时段");
  if (row.kind !== kind) throw new AppError("validation_failed", "请选择与活动类型一致的模板");
  const version = (previous?.version ?? 0) + 1;
  const fresh = proposed(row, version, input.template_id);
  const source = isDeepStrictEqual(fresh.phases, input.phases) ? "default" : "organizer";
  return {
    ...(previous ?? fresh),
    version,
    template_id: input.template_id,
    phase_source: source,
    time_zone: input.time_zone,
    phases: input.phases,
  };
}

async function apply(tx: Transaction, row: EventRow, input: Edit, now: Date) {
  const previous = await latestProfile(tx, row.id);
  if ("phases" in input) {
    const profile = await appendProfile(tx, row, configured(row, previous, input));
    const updated = await settle(tx, row, profile, now, { revised: true });
    return scheduleView(updated, profile, now, true);
  }
  if (row.status !== "published" || !previous?.phase_source) {
    throw new AppError("conflict", "请先发布活动并确认五个时段");
  }
  if (input.phase_id && !previous.phases.some((p) => p.id === input.phase_id)) {
    throw new AppError("validation_failed", "请从本场时段中选择");
  }
  const updated = await settle(tx, row, previous, now, { manual: input.phase_id });
  return scheduleView(updated, previous, now, true);
}

export async function editSchedule(runtime: EventRuntime, userId: string, id: string, input: Edit) {
  await requireManager(runtime.signups, userId, id);
  const result = await runtime.db.transaction(async (tx) => {
    const row = await lockedRow(tx, id);
    const now = runtime.clock();
    if (row.nextPhaseAt && row.nextPhaseAt <= now) {
      const profile = await latestProfile(tx, id);
      if (profile) await settle(tx, row, profile, now);
      return null;
    }
    requireLatest(row, input, now);
    return apply(tx, row, input, now);
  });
  if (!result) throw new AppError("conflict", "刚刚切换了时段，请刷新后重试");
  return result;
}
