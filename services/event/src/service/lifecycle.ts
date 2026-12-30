import { verifyEnrollment } from "./enrollment";
import type { EventRuntime } from "./runtime";
import { outboxMessage, posterKey } from "@jiaoji/schema";
import { checkSetup } from "../setup/service";
import { lockedRow, requireManager } from "./access";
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
import type { Transaction } from "./types";
import { outbox } from "@jiaoji/db";

/** 删草稿时顺手把海报图清掉 */
async function dropPoster(runtime: EventRuntime, eventId: string, id?: string) {
  const { objects } = runtime;

  if (id) await objects?.delete([posterKey(eventId, id)]).catch(() => undefined);
}

/** 改成直接加入后放行待审批的人。没放成不影响这次修改，主办方还能手动通过 */
export async function admitPending(runtime: EventRuntime, eventId: string) {
  const { signups } = runtime;

  await signups.admitPending({ event_id: eventId }).catch((error: unknown) => {
    console.warn("待审批的人没有自动放行", error);
  });
}

export async function publish(runtime: EventRuntime, userId: string, eventId: string) {
  const { signups, db, clock } = runtime;

  await requireManager(signups, userId, eventId, "own");
  await checkSetup(runtime, userId, eventId);
  const changed = await db.transaction(async (tx) => {
    const current = await lockedRow(tx, eventId);
    if (current.status === "published") return current;
    checkTimes(current.info);
    checkComplete(current.info);
    if (current.joinPolicy === "roster") await verifyEnrollment(runtime, tx, current, true);
    const [row] = await tx
      .update(events)
      .set({ status: "published", inviteCode: await freeCode(tx), updatedAt: clock() })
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

  await requireManager(signups, userId, eventId);
  const changed = await db.transaction(async (tx) => {
    const current = await lockedRow(tx, eventId);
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
    if (row.status !== "draft") {
      throw new AppError("conflict", "已发布的活动不能删除，可以提前结束它");
    }
    return row;
  };
  await requireManager(signups, userId, eventId, "own");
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

  await requireManager(signups, userId, eventId, "own");
  const ended = await db.transaction(async (tx) => {
    const current = await lockedRow(tx, eventId);
    const now = clock();
    if (current.status !== "published") throw new AppError("conflict", "发布之后才能结束");
    const { starts_at: start, ends_at: end } = current.info;
    if (end && Date.parse(end) <= now.getTime()) throw new AppError("conflict", "活动已经结束了");
    if (!current.info.untimed && (!start || Date.parse(start) > now.getTime())) {
      throw new AppError("conflict", "活动还没开始，改开始时间或者直接删掉更合适");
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
