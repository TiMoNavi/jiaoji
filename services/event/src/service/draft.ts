import { outbox } from "@jiaoji/db";
import { outboxMessage } from "@jiaoji/schema";
import { createFromTemplate } from "../setup/service";
import type { EventCreate } from "@jiaoji/schema";
import { verifyEnrollment } from "./enrollment";
import type { EventRow, Transaction } from "./types";
import { EMPTY_EVENT_INFO, EventInfo, resolveEventSettings, type EventEdit } from "@jiaoji/schema";
import { checkComplete, checkTimes, toDate } from "./validation";
import type { EventRuntime } from "./runtime";
import { events } from "../db";
import { eq } from "drizzle-orm";
import { saveProfile, latestProfile } from "./profile";
import { settle } from "../phases/advance";
import { resetReminders } from "../retention/window";
import { endedAt } from "./presentation";
import { AppError } from "@jiaoji/server";
import { lockedRow, notFound, requireManager } from "./access";
import { present } from "./presentation";
import { admitPending } from "./lifecycle";

function checkEnrollmentChanges(current: EventRow, edit: EventEdit) {
  if (!current.settings.admissions_closed) return;
  const changed = edit.join_policy !== undefined && edit.join_policy !== current.joinPolicy;
  if (edit.registration_paused === false || changed)
    throw new AppError("conflict", "本场活动已停止报名，不能再更改入场方式或恢复报名");
}

/** 主办方每次只提交改动项。后台字段和未编辑的设置都要保留。 */
function changedSettings(current: EventRow, settings: EventEdit["settings"]) {
  if (!settings) return undefined;
  return {
    ...current.settings,
    ...(settings.entrances
      ? { entrances: { ...current.settings.entrances, ...settings.entrances } }
      : {}),
    plaza: { ...current.settings.plaza, ...settings.plaza },
    album: { ...current.settings.album, ...settings.album },
  };
}

function eventChanges(current: EventRow, edit: EventEdit) {
  checkEnrollmentChanges(current, edit);
  const {
    kind,
    audience,
    join_policy: joinPolicy,
    people_visibility: peopleVisibility,
    registration_paused: registrationPaused,
    join_deadline: joinDeadline,
    announcement,
    settings,
    ...changes
  } = edit;
  if (current.setupPending) throw new AppError("conflict", "请先完成草稿配置，再编辑活动");
  if (current.templateId && kind && kind !== current.kind)
    throw new AppError("conflict", "更换模板请另建活动，现有板块会保留");
  const info = EventInfo.parse({ ...current.info, ...changes });
  checkTimes(info);
  if (current.status === "published") checkComplete(info);
  return {
    info,
    kind,
    audience,
    joinPolicy,
    peopleVisibility,
    registrationPaused,
    // null 表示清掉截止时间，undefined 表示不改
    joinDeadline: toDate(joinDeadline),
    announcement,
    settings: changedSettings(current, settings),
  };
}

function homeAnnouncementVersion(current: EventRow, announcement?: string) {
  const changed = announcement !== undefined && current.announcement !== announcement;
  // 清空也使旧版本失效，避免日后粘回原文时旧通知重新生效。
  return current.announcementRevision + (changed && current.status === "published" ? 1 : 0);
}

async function notifyHomeChange(tx: Transaction, current: EventRow, row: EventRow) {
  if (current.announcementRevision === row.announcementRevision || !row.announcement.trim()) return;
  await tx.insert(outbox).values(
    outboxMessage("notification.requested", row.id, {
      event_id: row.id,
      kind: "announcement",
      target_id: row.id,
      version: row.announcementRevision,
      occurred_at: row.updatedAt.toISOString(),
      recipient_ids: "active",
    }),
  );
}

export async function save(
  runtime: EventRuntime,
  tx: Transaction,
  current: EventRow,
  edit: EventEdit,
) {
  const { clock } = runtime;

  const eventId = current.id;
  const patch = eventChanges(current, edit);
  if (patch.joinPolicy === "roster" && current.joinPolicy !== "roster")
    await verifyEnrollment(runtime, tx, current, current.status === "published");
  if (
    current.status === "published" &&
    endedAt(current.info, clock()) &&
    (patch.info.ends_at !== current.info.ends_at || patch.info.starts_at !== current.info.starts_at)
  ) {
    throw new AppError("conflict", "活动已结束，请复制为新的活动再安排时间");
  }
  const [row] = await tx
    .update(events)
    .set({
      ...patch,
      ...resetReminders(current, patch.info.ends_at),
      announcementRevision: homeAnnouncementVersion(current, patch.announcement),
      updatedAt: clock(),
    })
    .where(eq(events.id, eventId))
    .returning();
  await notifyHomeChange(tx, current, row!);
  return alignProfile(tx, current, row!, clock());
}

async function alignProfile(tx: Transaction, current: EventRow, row: EventRow, now: Date) {
  const changed =
    row.kind !== current.kind ||
    row.audience !== current.audience ||
    row.info.capacity !== current.info.capacity ||
    row.info.starts_at !== current.info.starts_at ||
    row.info.ends_at !== current.info.ends_at;
  if (!changed) return row;
  if (row.status === "draft" && !(await latestProfile(tx, row.id))) {
    const phaseRevision = row.phaseRevision + 1;
    await tx.update(events).set({ phaseRevision }).where(eq(events.id, row.id));
    return { ...row, phaseRevision };
  }
  const profile = await saveProfile(tx, row);
  return settle(tx, row, profile, now, {
    revised: true,
    manual: row.kind !== current.kind ? null : row.manualPhase,
  });
}

export async function create(runtime: EventRuntime, userId: string, edit: EventCreate) {
  if (edit.template_id || edit.request_id) return createFromTemplate(runtime, userId, edit);
  const { db } = runtime;

  const {
    kind,
    audience,
    join_policy: joinPolicy,
    people_visibility: peopleVisibility,
    registration_paused: registrationPaused,
    join_deadline: joinDeadline,
    announcement,
    settings,
    ...changes
  } = edit;
  const info = EventInfo.parse({ ...EMPTY_EVENT_INFO, ...changes });
  checkTimes(info);
  const created = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(events)
      .values({
        info,
        kind,
        audience,
        joinPolicy,
        peopleVisibility,
        registrationPaused,
        joinDeadline: toDate(joinDeadline),
        announcement,
        settings: resolveEventSettings(settings),
        createdBy: userId,
      })
      .returning();
    if (!row) throw new AppError("internal", "未能创建活动");
    await runtime.signups.found({ event_id: row.id, user_id: userId }, tx);
    return row;
  });
  return present(runtime.signups, created, userId);
}

export async function get(runtime: EventRuntime, userId: string, eventId: string) {
  const { signups, db } = runtime;

  await requireManager(signups, userId, eventId);
  const [row] = await db.select().from(events).where(eq(events.id, eventId));
  if (!row) throw notFound();
  return present(signups, row, userId);
}

export async function update(
  runtime: EventRuntime,
  userId: string,
  eventId: string,
  edit: EventEdit,
) {
  const { signups, db } = runtime;

  await requireManager(signups, userId, eventId);
  const row = await db.transaction(async (tx) =>
    save(runtime, tx, await lockedRow(tx, eventId), edit),
  );
  if (edit.join_policy === "open" && row.status === "published" && !row.settings.admissions_closed)
    await admitPending(runtime, eventId);
  return present(signups, row, userId);
}
