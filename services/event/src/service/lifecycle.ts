import { isDeepStrictEqual } from "node:util";
import { checkInitialDraft, verifyEnrollment } from "./enrollment";
import type { EventRuntime } from "./runtime";
import {
  artworkFor,
  eventTemplate,
  outboxMessage,
  posterKey,
  type PublishPreview,
} from "@jiaoji/schema";
import { templateOf } from "../setup/reservation";
import { checkSetup } from "../setup/service";
import { lockedRow, requireEditable, requireManager } from "./access";
import { checkComplete, checkTimes } from "./validation";
import { eventChatEdits, eventProfiles, events } from "../db";
import { freeCode } from "./invitation";
import { eq } from "drizzle-orm";
import { saveProfile, latestProfile } from "./profile";
import { settle } from "../phases/advance";
import { recordSettings } from "../updates/record";
import { resetReminders } from "../retention/window";
import { present } from "./presentation";
import { AppError } from "@jiaoji/server";
import type { EventRow, Transaction } from "./types";
import { outbox } from "@jiaoji/db";

function publishedSettings(row: EventRow) {
  // 旧草稿还没有公开过，不能按旧版已发布公告推断为公开。
  const restrict = row.announcement && row.settings.announcement_public === undefined;
  return {
    ...row.settings,
    ...(restrict ? { announcement_public: false } : {}),
    artwork: artworkFor(templateOf(row)),
  };
}

/** 删草稿时顺手把海报图清掉 */
async function dropPoster(runtime: EventRuntime, eventId: string, id?: string) {
  const { objects } = runtime;

  if (id) await objects?.delete([posterKey(eventId, id)]).catch(() => undefined);
}

/** 在同一把场次锁内核对三屏预览，重试已发布的场次也不能跳过核对。 */
async function verifyPreview(
  runtime: EventRuntime,
  tx: Transaction,
  row: EventRow,
  userId: string,
  preview: PublishPreview,
) {
  checkInitialDraft(row, userId, preview, true);
  if (
    row.templateId !== preview.template_id ||
    row.kind !== eventTemplate(preview.template_id).kind ||
    row.joinPolicy !== preview.join_policy ||
    row.registrationPaused ||
    row.settings.admissions_closed ||
    row.joinDeadline ||
    !isDeepStrictEqual(row.info, preview.info)
  )
    throw new AppError("conflict", "原活动和预览不同，请打开原活动核对");
  const unavailable = () => new AppError("unavailable", "暂时无法核对报名资料，请先查看原活动");
  if (!runtime.rosters.verifyRegistration) throw unavailable();
  try {
    await runtime.rosters.verifyRegistration(tx, row.id, preview.registration);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw unavailable();
  }
}

export async function publish(
  runtime: EventRuntime,
  userId: string,
  eventId: string,
  preview?: PublishPreview,
) {
  const { signups, db, clock } = runtime;

  const changed = await db.transaction(async (tx) => {
    const current = await lockedRow(tx, eventId);
    await requireManager(signups, userId, eventId, "own", tx);
    requireEditable(current);
    if (preview) await verifyPreview(runtime, tx, current, userId, preview);
    if (current.status === "published") return current;
    checkSetup(current);
    checkTimes(current.info);
    checkComplete(current.info);
    if (current.joinPolicy === "roster") await verifyEnrollment(runtime, tx, current, true);
    const [row] = await tx
      .update(events)
      .set({
        status: "published",
        inviteCode: await freeCode(tx),
        updatedAt: clock(),
        settings: publishedSettings(current),
      })
      .where(eq(events.id, eventId))
      .returning();
    const profile = await saveProfile(tx, row!);
    return settle(tx, row!, profile, clock(), { revised: true });
  });
  return present(signups, changed, userId);
}

/** 作废旧邀请码，换一个新的。旧链接和旧海报随即失效 */
export async function resetCode(runtime: EventRuntime, userId: string, eventId: string) {
  const { signups, db, clock } = runtime;

  const changed = await db.transaction(async (tx) => {
    const current = await lockedRow(tx, eventId);
    await requireManager(signups, userId, eventId, "manage", tx);
    requireEditable(current);
    if (current.status !== "published") {
      throw new AppError("conflict", "发布后才有邀请码");
    }
    const [row] = await tx
      .update(events)
      .set({ inviteCode: await freeCode(tx, current.inviteCode), updatedAt: clock() })
      .where(eq(events.id, eventId))
      .returning();
    return recordSettings(tx, row!);
  });
  return present(signups, changed, userId);
}

/** 只能删草稿。发布过的活动有人报名、有邀请码，不能删 */
export async function remove(runtime: EventRuntime, userId: string, eventId: string) {
  const { signups, db } = runtime;

  const draft = async (tx: Transaction) => {
    const row = await lockedRow(tx, eventId);
    await requireManager(signups, userId, eventId, "own", tx);
    if (row.status !== "draft") {
      throw new AppError("conflict", "只有草稿能删除，已发布的活动会保留原记录");
    }
    return row;
  };
  // 删除事件与草稿一起提交。对话服务按已有消费组解绑，任一写入失败都不会留下半份删除。
  const poster = await db.transaction(async (tx) => {
    const row = await draft(tx);
    await tx.delete(eventChatEdits).where(eq(eventChatEdits.eventId, eventId));
    await tx.delete(eventProfiles).where(eq(eventProfiles.eventId, eventId));
    await signups.drop({ event_id: eventId }, tx);
    await tx.delete(events).where(eq(events.id, eventId));
    await tx.insert(outbox).values(outboxMessage("event.deleted", eventId, { event_id: eventId }));
    return row.settings.poster_id;
  });
  await dropPoster(runtime, eventId, poster);
}

/** 手动推进的活动发布即开始，同样记录真实的结束时刻。 */
export async function endNow(runtime: EventRuntime, userId: string, eventId: string) {
  const { signups, db, clock } = runtime;

  const ended = await db.transaction(async (tx) => {
    const current = await lockedRow(tx, eventId);
    await requireManager(signups, userId, eventId, "own", tx);
    const now = clock();
    requireEditable(current);
    if (current.status !== "published") throw new AppError("conflict", "发布之后才能结束");
    const { starts_at: start, ends_at: end } = current.info;
    if (end && Date.parse(end) <= now.getTime()) throw new AppError("conflict", "活动已经结束了");
    if (!current.info.untimed && (!start || Date.parse(start) > now.getTime())) {
      throw new AppError("conflict", "活动还没开始，可以改时间或取消活动");
    }
    const info = { ...current.info, ends_at: now.toISOString() };
    const [row] = await tx
      .update(events)
      .set({ info, ...resetReminders(current, info.ends_at), updatedAt: now })
      .where(eq(events.id, eventId))
      .returning();
    const profile = await latestProfile(tx, row!.id);
    return profile
      ? settle(tx, row!, profile, now, { revised: true, originalEnd: end })
      : recordSettings(tx, row!);
  });
  return present(signups, ended, userId);
}
