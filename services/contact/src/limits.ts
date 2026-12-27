import type { Db } from "@jiaoji/db";
import { AppError } from "@jiaoji/server";
import { and, count, eq, gte, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { contactGrants } from "./db";
import { now, type ExchangeServices } from "./scope";

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

export const dailyBlankLimit = z.coerce.number().int().positive().default(20);

type NewRequest = { requesterId: string; eventId: string; message: string | null };

/** 同一发起人对不同收件人也要排队。在获得锁之后按上海时间取发送日。 */
export async function sentAt(tx: Transaction, services: ExchangeServices, request: NewRequest) {
  if (request.message) return now(services);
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
