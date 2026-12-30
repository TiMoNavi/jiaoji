import { checkBaseline, retiredWidgets, retireContents, discardImages } from "./widget-instances";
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
import { lockedRow, notFound, requireEditable, requireManager } from "./access";
import { present } from "./presentation";
import { changeAnnouncement, initialAnnouncement, onlyAnnouncement } from "./announcement";
import {
  timeChanged,
  nextRevision,
  updateEnrollment,
  verifiedCreator,
  type VerifiedCreator,
} from "./changes";

function checkEnrollmentChanges(current: EventRow, edit: EventEdit) {
  if (!current.settings.admissions_closed) return;
  const changed = edit.join_policy !== undefined && edit.join_policy !== current.joinPolicy;
  if (edit.registration_paused === false || changed)
    throw new AppError("conflict", "本场活动已停止报名，不能再更改谁能来或恢复报名");
}

/** 主办方每次只提交改动项。后台字段和未编辑的设置都要保留。 */
function changedSettings(
  current: EventRow,
  settings: EventEdit["settings"],
  announcement: ReturnType<typeof changeAnnouncement>,
) {
  if (!settings) return announcement && { ...current.settings, ...announcement };
  checkBaseline(current, settings);
  return {
    ...current.settings,
    ...announcement,
    ...(settings.entrances
      ? { entrances: { ...current.settings.entrances, ...settings.entrances } }
      : {}),
    plaza: { ...current.settings.plaza, ...settings.plaza },
    album: { ...current.settings.album, ...settings.album },
  };
}

function checkInfo(current: EventRow, info: EventInfo, now: Date) {
  if (info.competition_entry !== current.info.competition_entry)
    throw new AppError("conflict", "创建时的参赛方式已固定，请到现场查看和调整作品板块");
  const published = current.status === "published";
  const manualEnd = published && current.info.untimed && endedAt(current.info, now);
  if (published && endedAt(current.info, now) && timeChanged(current.info, info))
    throw new AppError("conflict", "活动已结束，请复制为新的活动再安排时间");
  // 手动结束落下的时间是记录，其他资料仍按未定时活动校验。
  const entered = manualEnd ? { ...info, ends_at: null } : info;
  checkTimes(entered);
  if (published) checkComplete(entered);
}

function eventChanges(current: EventRow, edit: EventEdit, now: Date) {
  requireEditable(current);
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
  const scope = changeAnnouncement(current, edit);
  if (!scope && onlyAnnouncement(edit)) return;
  const info = EventInfo.parse({ ...current.info, ...changes });
  checkInfo(current, info, now);
  const nextSettings = changedSettings(current, settings, scope);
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

export async function save(
  runtime: EventRuntime,
  tx: Transaction,
  current: EventRow,
  edit: EventEdit,
  options: { userId: string; removedObjects?: string[]; creator?: VerifiedCreator },
) {
  const { clock } = runtime;

  const eventId = current.id;
  const patch = eventChanges(current, edit, clock());
  if (!patch) return current;
  if (patch.joinPolicy === "roster" && current.joinPolicy !== "roster")
    await verifyEnrollment(runtime, tx, current, current.status === "published");
  const [row] = await tx
    .update(events)
    .set({
      ...patch,
      ...resetReminders(current, patch.info.ends_at),
      announcementRevision: homeAnnouncementVersion(current, patch.announcement),
      changeRevision: nextRevision(current, patch.info),
      updatedAt: clock(),
    })
    .where(eq(events.id, eventId))
    .returning();
  await retireContents(runtime, tx, current, row!, options.removedObjects);
  const result = await alignProfile(tx, current, row!, clock());
  await updateEnrollment(runtime.signups, tx, current, result, options.creator, options.userId);
  return result;
}

async function alignProfile(tx: Transaction, current: EventRow, row: EventRow, now: Date) {
  const retime = timeChanged(current.info, row.info);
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
  const confirmed = current.info.time_pending && row.info.starts_at && row.info.ends_at;
  const profile = await saveProfile(
    tx,
    row,
    confirmed ? "confirmed" : retime ? "changed" : undefined,
  );
  let manual = row.info.untimed ? row.activePhase : row.manualPhase;
  if (current.info.time_pending && row.info.untimed)
    manual = profile.phases.find((step) => step.period === "live")?.id ?? null;
  return settle(tx, row, profile, now, {
    revised: true,
    silent: current.changeRevision !== row.changeRevision,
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
  if (edit.competition_entry)
    throw new AppError("validation_failed", "请先选择支持参赛方式的活动模板");
  const info = EventInfo.parse({ ...EMPTY_EVENT_INFO, ...edit });
  checkTimes(info);
  const created = await runtime.db.transaction(async (tx) => {
    const [row] = await tx
      .insert(events)
      .values({
        info,
        kind: edit.kind,
        audience: edit.audience,
        joinPolicy: edit.join_policy,
        peopleVisibility: edit.people_visibility,
        registrationPaused: edit.registration_paused,
        joinDeadline: toDate(edit.join_deadline),
        announcement: edit.announcement,
        settings: { ...resolveEventSettings(edit.settings), ...initialAnnouncement(edit) },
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
  if (!row || (row.status === "cancelled" && row.createdBy !== userId.toLowerCase()))
    throw notFound();
  return present(signups, row, userId);
}

export async function update(
  runtime: EventRuntime,
  userId: string,
  eventId: string,
  edit: EventEdit,
) {
  const { signups, db } = runtime;

  const creator = await verifiedCreator(runtime, userId, eventId, edit);
  const removedObjects: string[] = [];
  const items = edit.settings?.entrances?.widgets;
  const activities = items?.length ? (await setup(runtime, userId, eventId)).activities : [];
  const row = await db.transaction(async (tx) => {
    const current = await lockedRow(tx, eventId);
    await requireManager(signups, userId, eventId, "manage", tx);
    checkEntries(edit, activities);
    return save(runtime, tx, current, edit, { userId, removedObjects, creator });
  });
  await discardImages(runtime, removedObjects);
  return present(signups, row, userId);
}
