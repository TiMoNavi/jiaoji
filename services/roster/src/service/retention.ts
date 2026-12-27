import type { Db } from "@jiaoji/db";
import {
  ROSTER_INTERNAL,
  IsoDateTime,
  type InternalApi,
  type RosterEvent,
  type SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { eq } from "drizzle-orm";
import {
  accessLog,
  entries,
  rosters,
  studentApplications,
  claimReservations,
  registrationAnswers,
  registrationChecks,
  registrationClearances,
} from "../db";
import type { CopyAuthority } from "../forms/copy";
import { rosterTransaction } from "./locking";

export interface RosterAuthority extends CopyAuthority {
  signups: CopyAuthority["signups"] &
    Partial<Pick<InternalApi<typeof SIGNUP_INTERNAL>, "standing" | "roster">>;
  clock?: () => Date;
}

type CleanupInput = Parameters<InternalApi<typeof ROSTER_INTERNAL>["cleanup"]>[0];
const retention = 30 * 24 * 60 * 60 * 1000;

export function availableUntil(event: RosterEvent) {
  if (event.status === "draft" || event.ends_at === null) return Infinity;
  const end = Date.parse(event.ends_at);
  if (!IsoDateTime.safeParse(event.ends_at).success || !Number.isFinite(end))
    throw new AppError("conflict", "无法核对本场结束时间，请稍后再试");
  return end + retention;
}

export function assertRetained(deadline: number, now: Date) {
  if (!(now.getTime() < deadline))
    throw new AppError("gone", "本场已结束满 30 天，名单和报名资料已到期");
}

async function eventFor(events: CopyAuthority["events"], eventId: string) {
  const id = eventId.toLowerCase();
  const { event } = await events.brief({ event_id: id }).catch((error: unknown) => {
    if (error instanceof AppError) throw error;
    throw new AppError("unavailable", "暂时无法核对本场时间，请稍后重试");
  });
  if (!event || event.id.toLowerCase() !== id)
    throw new AppError("not_found", "找不到对应活动，请刷新");
  return event;
}

export async function checkRetention(
  events: CopyAuthority["events"],
  eventId: string,
  clock: () => Date,
) {
  const deadline = availableUntil(await eventFor(events, eventId));
  assertRetained(deadline, clock());
  return deadline;
}

/** 报名题本身没有答卷或填写人，可继续复制。删除活动时再移除题版。 */
export async function eraseEventDetails(db: Pick<Db, "delete">, eventId: string) {
  await db.delete(registrationChecks).where(eq(registrationChecks.eventId, eventId));
  await db.delete(registrationAnswers).where(eq(registrationAnswers.eventId, eventId));
  await db.delete(registrationClearances).where(eq(registrationClearances.eventId, eventId));
  await db.delete(claimReservations).where(eq(claimReservations.eventId, eventId));
  await db.delete(studentApplications).where(eq(studentApplications.eventId, eventId));
  await db.delete(entries).where(eq(entries.eventId, eventId));
  await db.delete(rosters).where(eq(rosters.eventId, eventId));
  await db.delete(accessLog).where(eq(accessLog.eventId, eventId));
}

export async function cleanup(db: Db, authority: RosterAuthority | undefined, input: CleanupInput) {
  if (!authority) throw new AppError("unavailable", "暂时无法确认本场清理时间，请稍后重试");
  if (!ROSTER_INTERNAL.cleanup.input.safeParse(input).success)
    throw new AppError("conflict", "请先确认本场已完成匿名汇总");
  const eventId = input.event_id.toLowerCase();
  // 已结束活动的起止时间不可修改。先从活动服务核对原始时间，再在本地事务中复查截止点。
  const event = await eventFor(authority.events, eventId);
  const until = availableUntil(event);
  const clock = authority.clock ?? (() => new Date());
  if (
    event.status !== "published" ||
    !event.ends_at ||
    Date.parse(event.ends_at) !== Date.parse(input.ends_at)
  ) {
    throw new AppError("conflict", "活动结束时间与汇总不一致，请核对后再试");
  }
  return rosterTransaction({ db }, eventId, async (tx) => {
    if (!(clock().getTime() >= until))
      throw new AppError("conflict", "活动结束未满 30 天，暂不能清理");
    await eraseEventDetails(tx, eventId);
    return { cleaned: true as const };
  });
}
