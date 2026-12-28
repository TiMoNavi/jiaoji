import type { Db } from "@jiaoji/db";
import { AppError } from "@jiaoji/server";
import { and, count, eq, gte, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { contactGrants } from "./db";
import { now, type ExchangeServices } from "./scope";

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

export const dailyBlankLimit = z.coerce.number().int().positive().default(20);
export const withdrawResendLimit = z
  .union([z.number(), z.string().trim().regex(/^\d+$/u).transform(Number)])
  .pipe(z.int().nonnegative())
  .default(1);

type NewRequest = {
  requesterId: string;
  targetId: string;
  eventId: string;
  message: string | null;
};

/** 持有双方的锁且已排除重试和来件。只看同场同向发过的请求，不看留言和当前入场编号。 */
async function checkResends(tx: Transaction, request: NewRequest, limit: number) {
  const grants = contactGrants;
  // 旧版撤回与自动清理均无决定时间，无法可靠区分，只从首次有明确决定的撤回起计。
  const withdrawn = and(eq(grants.status, "revoked"), eq(grants.decidedAt, grants.revokedAt));
  const history = tx
    .select({
      created: grants.createdAt,
      first: sql`min(${grants.createdAt}) filter (where ${withdrawn}) over ()`.as(
        "first_withdrawn",
      ),
    })
    .from(grants)
    .where(
      and(
        eq(grants.requesterId, request.requesterId),
        eq(grants.targetId, request.targetId),
        eq(grants.eventId, request.eventId),
        eq(grants.via, "request"),
      ),
    )
    .as("history");
  const [totals] = await tx
    .select({
      latest: sql<string | null>`max(${history.created})::text`,
      resends: sql<number>`count(*) filter (where ${history.created} > ${history.first})`.mapWith(
        Number,
      ),
      hasWithdrawal: sql<boolean>`count(${history.first}) > 0`,
    })
    .from(history);
  if (totals!.hasWithdrawal && totals!.resends >= limit)
    throw new AppError(
      "resend_limit_reached",
      "这场活动里给 TA 重发请求的次数已用完。可以看看其他人。",
    );
  return totals!.latest;
}

export async function sentAt(tx: Transaction, services: ExchangeServices, request: NewRequest) {
  const limit = withdrawResendLimit.parse(services.withdrawResendLimit);
  const latest = await checkResends(tx, request, limit);
  const at = request.message ? now(services) : await blankSentAt(tx, services, request);
  // 服务时钟只有毫秒精度。相同毫秒内的多次发送用数据库的微秒位保留先后顺序。
  if (!latest) return at;
  return sql<Date>`greatest(${at.toISOString()}::timestamptz, ${latest}::timestamptz + interval '1 microsecond')`;
}

/** 同一发起人对不同收件人也要排队。在获得锁之后按上海时间取发送日。 */
async function blankSentAt(tx: Transaction, services: ExchangeServices, request: NewRequest) {
  const limit = dailyBlankLimit.parse(services.dailyBlankLimit);
  const { requesterId, eventId } = request;
  const key = "blank:" + requesterId + ":" + eventId;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
  const at = now(services);
  const midnight = sql`date_trunc('day', ${at.toISOString()}::timestamptz at time zone 'Asia/Shanghai')`;
  const [used] = await tx
    .select({ value: count() })
    .from(contactGrants)
    .where(
      and(
        eq(contactGrants.requesterId, requesterId),
        eq(contactGrants.eventId, eventId),
        sql`${contactGrants.initiallyBlank} AND ${contactGrants.via} = 'request'`,
        gte(contactGrants.createdAt, sql`${midnight} at time zone 'Asia/Shanghai'`),
        lt(
          contactGrants.createdAt,
          sql`(${midnight} + interval '1 day') at time zone 'Asia/Shanghai'`,
        ),
      ),
    );
  if (used!.value >= limit)
    throw new AppError(
      "rate_limited",
      `你今天在这场活动已发出 ${limit} 次无留言请求。可以写一句话再发，或明天再试。`,
    );
  return at;
}
