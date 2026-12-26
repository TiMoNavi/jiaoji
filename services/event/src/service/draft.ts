import type { EventRow, Transaction } from "./types";
import { EMPTY_EVENT_INFO, EventInfo, resolveEventSettings, type EventEdit } from "@jiaoji/schema";
import { checkComplete, checkTimes, toDate } from "./validation";
import type { EventRuntime } from "./runtime";
import { events } from "../db";
import { eq } from "drizzle-orm";
import { saveProfile } from "./profile";
import { AppError } from "@jiaoji/server";
import { found, lockedRow, notFound, requireManager } from "./access";
import { present } from "./presentation";
import { admitPending } from "./lifecycle";

function eventChanges(current: EventRow, edit: EventEdit) {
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
    // 只改传来的项，其余保持
    settings: settings
      ? {
          ...current.settings,
          plaza: { ...current.settings.plaza, ...settings.plaza },
          album: { ...current.settings.album, ...settings.album },
        }
      : undefined,
  };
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
  const { info } = patch;
  const [row] = await tx
    .update(events)
    .set({
      ...patch,
      updatedAt: clock(),
    })
    .where(eq(events.id, eventId))
    .returning();
  const profileChanged =
    row!.kind !== current.kind ||
    row!.audience !== current.audience ||
    info.capacity !== current.info.capacity;
  if (row!.status === "published" && profileChanged) await saveProfile(tx, row!);
  return row!;
}

export async function create(runtime: EventRuntime, userId: string, edit: EventEdit) {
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
    return row;
  });
  return found(runtime, created, userId);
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
  if (edit.join_policy === "open" && row.status === "published")
    await admitPending(runtime, eventId);
  return present(signups, row, userId);
}
