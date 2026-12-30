import { outbox } from "@jiaoji/db";
import { checkBaseline, retiredWidgets, retireContents, discardImages } from "./widget-instances";
import { outboxMessage } from "@jiaoji/schema";
import { createFromTemplate, setup } from "../setup/service";
import type { EventCreate } from "@jiaoji/schema";
import { verifyEnrollment } from "./enrollment";
import type { EventRow, Transaction } from "./types";
import { EMPTY_EVENT_INFO, EventInfo, resolveEventSettings, type EventEdit } from "@jiaoji/schema";
import { checkComplete, checkTimes, toDate } from "./validation";
import type { EventRuntime } from "./runtime";
import { events } from "../db";
import { eq } from "drizzle-orm";
import { saveProfile, latestProfile, reviseArchive } from "./profile";
import { settle } from "../phases/advance";
import { recordSettings } from "../updates/record";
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
  checkBaseline(current, settings);
  return {
    ...current.settings,
    ...(settings.entrances
      ? { entrances: { ...current.settings.entrances, ...settings.entrances } }
      : {}),
    plaza: { ...current.settings.plaza, ...settings.plaza },
    album: { ...current.settings.album, ...settings.album },
  };
}

function checkInfo(current: EventRow, info: EventInfo, now: Date) {
  const published = current.status === "published";
  const manualEnd = published && current.info.untimed && endedAt(current.info, now);
  if (
    published &&
    endedAt(current.info, now) &&
    (info.ends_at !== current.info.ends_at ||
      info.starts_at !== current.info.starts_at ||
      !!info.untimed !== !!current.info.untimed)
  )
    throw new AppError("conflict", "活动已结束，请复制为新的活动再安排时间");
  // 手动结束落下的时间是记录，其他资料仍按未定时活动校验。
  const entered = manualEnd ? { ...info, ends_at: null } : info;
  checkTimes(entered);
  if (published) checkComplete(entered);
}

function eventChanges(current: EventRow, edit: EventEdit, now: Date) {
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
  checkInfo(current, info, now);
  const nextSettings = changedSettings(current, settings);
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
    settings: nextSettings,
    retiredWidgetIds: retiredWidgets(current, nextSettings),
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
  removedObjects?: string[],
) {
  const { clock } = runtime;

  const eventId = current.id;
  const patch = eventChanges(current, edit, clock());
  if (patch.joinPolicy === "roster" && current.joinPolicy !== "roster")
    await verifyEnrollment(runtime, tx, current, current.status === "published");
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
  await retireContents(runtime, tx, current, row!, removedObjects);
  await notifyHomeChange(tx, current, row!);
  return alignProfile(tx, current, row!, clock());
}

async function alignProfile(tx: Transaction, current: EventRow, row: EventRow, now: Date) {
  const retime =
    !!row.info.untimed !== !!current.info.untimed ||
    row.info.starts_at !== current.info.starts_at ||
    row.info.ends_at !== current.info.ends_at;
  const changed =
    retime ||
    row.kind !== current.kind ||
    row.audience !== current.audience ||
    row.info.capacity !== current.info.capacity;
  if (!changed) return recordSettings(tx, row);
  if (row.status === "draft" && !(await latestProfile(tx, row.id))) {
    const phaseRevision = row.phaseRevision + 1;
    await tx.update(events).set({ phaseRevision }).where(eq(events.id, row.id));
    return recordSettings(tx, { ...row, phaseRevision });
  }
  if (current.status === "published" && endedAt(current.info, now)) {
    await reviseArchive(tx, row);
    return recordSettings(tx, row);
  }
  const profile = await saveProfile(tx, row, retime);
  const manual = row.info.untimed ? row.activePhase : row.manualPhase;
  return settle(tx, row, profile, now, {
    revised: true,
    manual: profile.phases.some((phase) => phase.id === manual) ? manual : null,
  });
}

function checkEntries(edit: EventEdit, activities: readonly { id: string }[] = []) {
  const entrances = edit.settings?.entrances;
  if (!entrances) return;
  const order = entrances.order ?? [];
  if (new Set(order.map((key) => key.toLowerCase())).size !== order.length)
    throw new AppError("validation_failed", "入口排序中有重复项，请重新选择");
  const used = new Set(activities.map(({ id }) => id.toLowerCase()));
  for (const widget of entrances.widgets ?? []) {
    const id = widget.id.toLowerCase();
    if (used.has(id)) throw new AppError("validation_failed", "入口编号重复，请重新添加小组件");
    used.add(id);
  }
}

export async function create(runtime: EventRuntime, userId: string, edit: EventCreate) {
  checkEntries(edit);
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

  const removedObjects: string[] = [];
  const items = edit.settings?.entrances?.widgets;
  const activities = items?.length ? (await setup(runtime, userId, eventId)).activities : [];
  const row = await db.transaction(async (tx) => {
    const current = await lockedRow(tx, eventId);
    await requireManager(signups, userId, eventId, "manage", tx);
    checkEntries(edit, activities);
    return save(runtime, tx, current, edit, removedObjects);
  });
  await discardImages(runtime, removedObjects);
  if (edit.join_policy === "open" && row.status === "published" && !row.settings.admissions_closed)
    await admitPending(runtime, eventId);
  return present(signups, row, userId);
}
