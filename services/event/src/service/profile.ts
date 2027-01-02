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
import { placePhases } from "../phases/timing";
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
    entry: row.info.competition_entry,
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
    row.info.time_pending,
  );
}

async function record(tx: Transaction, row: EventRow, profile: EventProfile) {
  await tx.insert(eventProfiles).values({ eventId: row.id, version: profile.version, profile });
  return profile;
}

export async function appendProfile(tx: Transaction, row: EventRow, profile: EventProfile) {
  if (profile.phase_source) checkSchedule(row, profile);
  return record(tx, row, profile);
}

/** 普通场换镜头时保留本场步骤和实际来源。只有修改时间才重新分配默认边界。 */
function retainedDefaults(row: EventRow, previous: EventProfile, retime: boolean) {
  if (!retime && row.kind === previous.kind) return previous.phases;
  const template = previous.template_id ?? previous.kind;
  const phases = currentGuides(template, previous.phases).map((phase) => {
    const step = { ...phase, ...phaseAttributes(template, phase) };
    if (retime) {
      delete step.starts_at;
      delete step.until;
    }
    return step;
  });
  return retime ? placePhases(phases, row.info.starts_at, row.info.ends_at) : phases;
}

function revise(row: EventRow, previous: EventProfile | undefined, retime: boolean) {
  if (!previous) return proposed(row, 1);
  const version = previous.version + 1;
  const changed = row.kind !== previous.kind;
  if (changed && previous.phase_source !== "default")
    throw new AppError("conflict", "这场活动有原有时段，请保留原类型，或另建一场");
  const defaults = proposed(row, version, changed ? undefined : previous.template_id);
  if (previous.phase_source !== "default") {
    return { ...previous, version, size: defaults.size, audience: row.audience };
  }
  if (row.status !== "published") return { ...defaults, time_zone: previous.time_zone };
  const phases = retainedDefaults(row, previous, retime);
  return {
    ...(changed ? defaults : previous),
    version,
    size: defaults.size,
    audience: row.audience,
    phases,
    time_zone: previous.time_zone,
  };
}

/** 提前结束保留原始起止安排。只改活动资料时不按缩短后的时间重算或改写当前回顾。 */
export async function reviseArchive(tx: Transaction, row: EventRow) {
  const previous = await latestProfile(tx, row.id);
  if (!previous) return appendProfile(tx, row, proposed(row, 1));
  return record(tx, row, revise(row, previous, false));
}

export async function saveProfile(
  tx: Transaction,
  row: EventRow,
  retime?: "confirmed" | "changed",
) {
  const previous = await latestProfile(tx, row.id);
  const profile = revise(row, previous, !!retime);
  // 待定时不允许填写步骤时间。第一次定时可沿用主办方排好的顺序，之后改期仍须校验自定义边界。
  if (retime === "confirmed" && profile.phase_source === "organizer") {
    const template = profile.template_id ?? profile.kind;
    const steps = profile.phases.map((step) => ({ ...step, ...phaseAttributes(template, step) }));
    profile.phases = placePhases(steps, row.info.starts_at, row.info.ends_at);
  }
  return appendProfile(tx, row, profile);
}
