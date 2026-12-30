import type { EventRow, Transaction } from "./types";
import type { Db } from "@jiaoji/db";
import { eventProfiles, events } from "../db";
import { desc, eq } from "drizzle-orm";
import { buildEventProfile } from "../defaults";
import {
  phaseAttributes,
  type EventKind,
  type EventProfile,
  type EventTemplateId,
} from "@jiaoji/schema";
import { currentGuides } from "../guides";
import { AppError } from "@jiaoji/server";
import { validateSchedule } from "../phases/clock";

/** 一条查询取时间表及其版本，防止两次查询之间切段或修改档案。 */
export async function readWithProfile(db: Db, eventId: string) {
  const [record] = await db
    .select({ row: events, profile: eventProfiles.profile })
    .from(events)
    .leftJoin(eventProfiles, eq(eventProfiles.eventId, events.id))
    .where(eq(events.id, eventId))
    .orderBy(desc(eventProfiles.version))
    .limit(1);
  return record;
}

export async function latestProfile(tx: Transaction, eventId: string) {
  const [latest] = await tx
    .select()
    .from(eventProfiles)
    .where(eq(eventProfiles.eventId, eventId))
    .orderBy(desc(eventProfiles.version))
    .limit(1);
  return latest?.profile;
}

export function proposed(
  row: EventRow,
  version: number,
  template: EventTemplateId | undefined = row.templateId ?? undefined,
) {
  return buildEventProfile({
    kind: row.kind as EventKind,
    ...(template ? { template } : {}),
    audience: row.audience,
    capacity: row.info.capacity,
    start: row.info.starts_at,
    untimed: row.info.untimed,
    end: row.info.ends_at,
    version,
  });
}

export function checkSchedule(row: EventRow, profile: EventProfile) {
  validateSchedule(
    profile.phases,
    profile.template_id ?? profile.kind,
    row.info.starts_at ? new Date(row.info.starts_at) : null,
    row.info.ends_at ? new Date(row.info.ends_at) : null,
    row.info.untimed,
  );
}

export async function appendProfile(tx: Transaction, row: EventRow, profile: EventProfile) {
  if (profile.phase_source) checkSchedule(row, profile);
  await tx.insert(eventProfiles).values({ eventId: row.id, version: profile.version, profile });
  return profile;
}

function updateKind(row: EventRow, previous: EventProfile) {
  if (previous.phase_source !== "default")
    throw new AppError("conflict", "这场活动有原有时段，请保留原类型，或另建一场");
  const next = proposed(row, previous.version + 1);
  if (row.status !== "published") return next;
  // 已发布的普通场仍可更新镜头，不能绕过时段确认删掉当前安排。
  const template = previous.template_id ?? previous.kind;
  const phases = currentGuides(template, previous.phases).map((phase) => ({
    ...phase,
    ...phaseAttributes(template, phase),
  }));
  return { ...next, phases, phase_source: "organizer" as const, time_zone: previous.time_zone };
}

function revise(row: EventRow, previous: EventProfile | undefined) {
  if (!previous) return proposed(row, 1);
  const version = previous.version + 1;
  if (row.kind !== previous.kind) return updateKind(row, previous);
  const defaults = proposed(row, version, previous.template_id);
  // 已开场改成手动时，保留正在显示的步骤和后续安排。
  if (
    previous.phase_source === "default" &&
    row.activePhase &&
    row.info.untimed &&
    previous.phases.some((phase) => phase.starts_at || phase.until)
  ) {
    const phases = previous.phases.map((phase) => {
      const step = { ...phase };
      delete step.starts_at;
      delete step.until;
      return step;
    });
    return {
      ...defaults,
      phases,
      phase_source: "organizer" as const,
      time_zone: previous.time_zone,
    };
  }
  return {
    ...previous,
    version,
    size: defaults.size,
    audience: row.audience,
    phases: previous.phase_source === "default" ? defaults.phases : previous.phases,
  };
}

export async function saveProfile(tx: Transaction, row: EventRow) {
  const previous = await latestProfile(tx, row.id);
  return appendProfile(tx, row, revise(row, previous));
}
