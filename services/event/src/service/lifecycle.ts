import { inspectEnrollment, verifyEnrollment, ensureIdle } from "./enrollment";
import type { EventRuntime } from "./runtime";
import { outboxMessage, posterKey } from "@jiaoji/schema";
import { found, lockedRow, requireManager } from "./access";
import { checkComplete } from "./validation";
import { eventChatEdits, eventProfiles, events } from "../db";
import { freeCode } from "./invitation";
import { eq } from "drizzle-orm";
import { saveProfile, latestProfile } from "./profile";
import { settle } from "../phases/advance";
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
  const review = await inspectEnrollment(runtime, eventId, "publish");
  const changed = await db.transaction(async (tx) => {
    const current = await lockedRow(tx, eventId);
    if (current.status === "published") return current;
    checkComplete(current.info);
    if (current.joinPolicy === "roster") verifyEnrollment(current, clock(), review, true);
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
    return row!;
  });
  return present(signups, changed, userId);
}

/** 复制成一场新的草稿：内容、类型、报名方式都带过去，日期、邀请码和成员不带 */
export async function duplicate(runtime: EventRuntime, userId: string, eventId: string) {
  const { signups, db } = runtime;

  await requireManager(signups, userId, eventId, "own");
  const copy = await db.transaction(async (tx) => {
    const source = await lockedRow(tx, eventId);
    const title = `${source.info.title}（复制）`.slice(0, 40);
    const info = { ...source.info, title, starts_at: null, ends_at: null };
    const [row] = await tx
      .insert(events)
      .values({
        info,
        kind: source.kind,
        audience: source.audience,
        joinPolicy: source.joinPolicy,
        peopleVisibility: source.peopleVisibility,
        settings: { ...source.settings, poster_id: undefined },
        createdBy: userId,
      })
      .returning();
    if (!row) throw new AppError("internal", "未能复制活动");
    return row;
  });
  return found(runtime, copy, userId);
}

/** 只能删草稿。发布过的活动有人报名、有邀请码，不能删 */
export async function remove(runtime: EventRuntime, userId: string, eventId: string) {
  const { signups, db, chats } = runtime;

  const draft = async (tx: Transaction) => {
    const row = await lockedRow(tx, eventId);
    ensureIdle(row, runtime.clock());
    if (row.status !== "draft") {
      throw new AppError("conflict", "已发布的活动不能删除，可以提前结束它");
    }
    return row;
  };
  await requireManager(signups, userId, eventId, "own");
  // 解绑对话可能跨服务，不能夹在事务里：先确认能删，解绑，再删
  await db.transaction(draft);
  await chats.unbindEvent(eventId);
  const poster = await db.transaction(async (tx) => {
    const row = await draft(tx);
    await tx.delete(eventChatEdits).where(eq(eventChatEdits.eventId, eventId));
    await tx.delete(eventProfiles).where(eq(eventProfiles.eventId, eventId));
    await tx.delete(events).where(eq(events.id, eventId));
    await tx.insert(outbox).values(outboxMessage("event.deleted", eventId, { event_id: eventId }));
    return row.settings.poster_id;
  });
  // 删完活动再清成员记录；清不掉也只是留下读不到的记录
  await signups.drop({ event_id: eventId }).catch((error: unknown) => {
    console.warn("成员记录没有清掉", error);
  });
  await dropPoster(runtime, eventId, poster);
}

/** 提前结束：把结束时间改成现在。已经开始的活动才能提前结束 */
export async function endNow(runtime: EventRuntime, userId: string, eventId: string) {
  const { signups, db, clock } = runtime;

  await requireManager(signups, userId, eventId, "own");
  const ended = await db.transaction(async (tx) => {
    const current = await lockedRow(tx, eventId);
    const now = clock();
    if (current.status !== "published") throw new AppError("conflict", "发布之后才能结束");
    const { starts_at: start, ends_at: end } = current.info;
    if (end && Date.parse(end) <= now.getTime()) throw new AppError("conflict", "活动已经结束了");
    if (!start || Date.parse(start) > now.getTime()) {
      throw new AppError("conflict", "活动还没开始，改开始时间或者直接删掉更合适");
    }
    const info = { ...current.info, ends_at: now.toISOString() };
    const [row] = await tx
      .update(events)
      .set({ info, updatedAt: now })
      .where(eq(events.id, eventId))
      .returning();
    const profile = await latestProfile(tx, row!.id);
    return profile ? settle(tx, row!, profile, now, { revised: true }) : row!;
  });
  return present(signups, ended, userId);
}
