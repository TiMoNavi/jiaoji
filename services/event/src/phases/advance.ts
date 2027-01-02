import { and, eq, lte } from "drizzle-orm";
import { outbox, type Db } from "@jiaoji/db";
import { outboxMessage, phaseAttributes, type EventProfile } from "@jiaoji/schema";
import { events } from "../db";
import { lockedRow, notFound } from "../service/access";
import { endedAt } from "../service/presentation";
import { latestProfile, readWithProfile } from "../service/profile";
import type { EventRow, Transaction } from "../service/types";
import { recordSettings } from "../updates/record";
import { phaseAt } from "./clock";

export function choice(
  row: EventRow,
  profile: EventProfile,
  now: Date,
  manual: string | null,
  originalEnd?: string | null,
) {
  if (row.status !== "published" || !profile.phase_source)
    return { id: null, next: null, manual: null };
  const template = profile.template_id ?? profile.kind;
  const phases = profile.phases.map((phase) => {
    const step = { ...phase, ...phaseAttributes(template, phase) };
    // 提前结束时，原本紧跟结束的回顾立即可看。另行安排的回顾不提前。
    if (
      originalEnd &&
      step.period === "after" &&
      Date.parse(step.starts_at ?? "") === Date.parse(originalEnd)
    )
      step.starts_at = now.toISOString();
    return step;
  });
  if (row.info.time_pending) {
    const before = phases.find((step) => step.period === "before");
    return { id: before?.id ?? null, next: null, manual: null };
  }
  const end = row.info.ends_at ? new Date(row.info.ends_at) : null;
  return { ...phaseAt(phases, now, manual, end), manual: endedAt(row.info, now) ? null : manual };
}

type Options = {
  silent?: boolean;
  manual?: string | null;
  revised?: boolean;
  originalEnd?: string | null;
};

/** 调用方先锁定同一场。只有当前时段编号真的改变才投递，改文案或恢复自动不会重发。 */
export async function settle(
  tx: Transaction,
  row: EventRow,
  profile: EventProfile,
  now: Date,
  options: Options = {},
) {
  const manual = options.manual === undefined ? row.manualPhase : options.manual;
  const selected = choice(row, profile, now, manual, options.originalEnd);
  const changed = row.activePhase !== selected.id;
  if (
    !changed &&
    !options.revised &&
    row.manualPhase === selected.manual &&
    row.nextPhaseAt?.getTime() === selected.next?.getTime()
  )
    return row;
  const phaseRevision = row.phaseRevision + 1;
  const patch = {
    phaseRevision,
    activePhase: selected.id,
    manualPhase: selected.manual,
    nextPhaseAt: selected.next,
  };
  await tx.update(events).set(patch).where(eq(events.id, row.id));
  if (changed && selected.id && (row.activePhase || row.nextPhaseAt)) {
    const message = outboxMessage("event.phase.changed", row.id, {
      event_id: row.id,
      phase_id: selected.id,
      phase_version: phaseRevision,
      ...(options.silent && { silent: true }),
    });
    await tx.insert(outbox).values(message);
  } else {
    // 沿用原有切换通知的触发规则。改文案、发布及空档也要让别处的后台重新读取。
    await recordSettings(tx, row);
  }
  return { ...row, ...patch };
}

async function updateIfDue(tx: Transaction, row: EventRow, now: Date) {
  const profile = await latestProfile(tx, row.id);
  if (!profile) throw notFound();
  return { row: await settle(tx, row, profile, now), profile, now };
}

export async function currentSchedule(db: Db, id: string, clock: () => Date) {
  const data = await readWithProfile(db, id);
  if (!data) return null;
  const now = clock();
  if (!data.row.nextPhaseAt || data.row.nextPhaseAt > now) return { ...data, now };
  return db.transaction(async (tx) => updateIfDue(tx, await lockedRow(tx, id), clock()));
}

/** 无人打开页面也推进。多个实例只领取自己锁到的行，读请求可抢先完成同一轮更新。 */
export function advanceDuePhases(db: Db, clock = () => new Date()) {
  return db.transaction(async (tx) => {
    const now = clock();
    const rows = await tx
      .select()
      .from(events)
      .where(and(eq(events.status, "published"), lte(events.nextPhaseAt, now)))
      .orderBy(events.nextPhaseAt, events.id)
      .limit(25)
      .for("update", { skipLocked: true });
    for (const row of rows) await updateIfDue(tx, row, now);
    return rows.length;
  });
}
