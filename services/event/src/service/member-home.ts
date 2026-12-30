import { HomeEvent, resolveEventSettings } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { currentSchedule } from "../phases/advance";
import { currentGuides } from "../guides";
import { gapAt } from "../phases/read";
import { memberOf } from "./members";
import { endedAt, publication } from "./presentation";
import type { EventRuntime } from "./runtime";

export async function memberHome(runtime: EventRuntime, userId: string, eventId: string) {
  const member = await memberOf(runtime.signups, eventId, userId);
  if (member?.event_id !== eventId || member.state !== "active") return null;
  const state = await currentSchedule(runtime.db, eventId, runtime.clock);
  if (!state || !["published", "cancelled"].includes(state.row.status)) return null;
  const { row, profile, now } = state;
  if (!profile) throw new AppError("unavailable", "本场时段暂时无法读取，请稍后刷新");
  return HomeEvent.parse({
    id: row.id,
    ...publication(row),
    settings: resolveEventSettings(row.settings),
    info: row.info,
    announcement: row.announcement,
    as_of: now.toISOString(),
    ended: row.status === "cancelled" || endedAt(row.info, now),
    phases: profile.phase_source
      ? currentGuides(profile.template_id ?? profile.kind, profile.phases)
      : profile.phases,
    current_phase: row.activePhase,
    phase_version: row.phaseRevision,
    phase_gap: gapAt(row, profile, now),
    next_phase_at: row.nextPhaseAt?.toISOString() ?? null,
    time_zone: profile.time_zone ?? "Asia/Shanghai",
    template_id: profile.template_id ?? null,
  });
}
