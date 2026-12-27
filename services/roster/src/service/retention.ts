import type { Db } from "@jiaoji/db";
import {
  ROSTER_INTERNAL,
  IsoDateTime,
  type InternalApi,
  type RosterEvent,
  type SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { count, eq, sql } from "drizzle-orm";
import {
  accessLog,
  entries,
  rosters,
  rosterTotals,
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

export function availableUntil(event: Pick<RosterEvent, "status" | "ends_at">) {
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

/** 一条查询同时看实时和冻结数字，避免清理恰在两次读之间提交而误报为零。 */
export async function rosterSummary(db: Db, eventId: string) {
  const current = db
    .select({
      total: count().as("live_total"),
      claimed: sql`count(*) filter (where ${entries.status} = 'claimed')`.as("live_claimed"),
    })
    .from(entries)
    .where(eq(entries.eventId, eventId))
    .as("current_totals");
  const [summary] = await db
    .select({
      total: sql`coalesce(${rosterTotals.total}, ${current.total})`.mapWith(Number),
      claimed: sql`coalesce(${rosterTotals.claimed}, ${current.claimed})`.mapWith(Number),
    })
    .from(current)
    .leftJoin(rosterTotals, eq(rosterTotals.eventId, eventId));
  return summary!;
}

/** 报名题本身没有答卷或填写人，可继续复制。删除活动时再移除题版。 */
export async function eraseEventDetails(db: Pick<Db, "delete">, eventId: string) {
  await db.delete(registrationChecks).where(eq(registrationChecks.eventId, eventId));
  await db.delete(registrationAnswers).where(eq(registrationAnswers.eventId, eventId));
  await db.delete(registrationClearances).where(eq(registrationClearances.eventId, eventId));
  await db.delete(claimReservations).where(eq(claimReservations.eventId, eventId));
  await db.delete(studentApplications).where(eq(studentApplications.eventId, eventId));
  const removed = await db
    .delete(entries)
    .where(eq(entries.eventId, eventId))
    .returning({ status: entries.status });
  await db.delete(rosters).where(eq(rosters.eventId, eventId));
  await db.delete(accessLog).where(eq(accessLog.eventId, eventId));
  return {
    total: removed.length,
    claimed: removed.filter((row) => row.status === "claimed").length,
  };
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
    // 只数本次实际清掉的状态。注销已先删掉的行不再计入，空重试不覆盖原有汇总。
    const totals = await eraseEventDetails(tx, eventId);
    if (totals.total)
      await tx
        .insert(rosterTotals)
        .values({ eventId, ...totals })
        .onConflictDoNothing();
    return { cleaned: true as const };
  });
}
