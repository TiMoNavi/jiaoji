import type { Db } from "@jiaoji/db";
import { and, count, eq, sql } from "drizzle-orm";
import { modelCalls as calls } from "../db";
import type { UsageEntry, UsageTotals } from "./types";
import { conflict, idOf, usageEntry } from "./validate";

export async function recordUsage(db: Db, input: UsageEntry, clock: () => Date) {
  const value = usageEntry(input);
  return db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(calls)
      .values({ ...value, createdAt: clock() })
      .onConflictDoNothing()
      .returning({ id: calls.callId });
    if (inserted) return inserted.id;
    const [prior] = await tx
      .select({ prompt: calls.prompt, completion: calls.completion })
      .from(calls)
      .where(
        and(
          eq(calls.callId, value.callId),
          eq(calls.eventId, value.eventId),
          eq(calls.userId, value.userId),
        ),
      );
    if (!prior || prior.prompt !== value.prompt || prior.completion !== value.completion)
      throw conflict();
    return value.callId;
  });
}

export async function usage(db: Db, userId: string, eventId?: string): Promise<UsageTotals> {
  const [totals] = await db
    .select({
      calls: count(),
      prompt: sql`coalesce(sum(${calls.prompt}),0)`.mapWith(Number),
      completion: sql`coalesce(sum(${calls.completion}),0)`.mapWith(Number),
      missing:
        sql`count(*) filter (where ${calls.prompt} is null or ${calls.completion} is null)`.mapWith(
          Number,
        ),
    })
    .from(calls)
    .where(
      and(
        eq(calls.userId, idOf(userId)),
        eventId === undefined ? undefined : eq(calls.eventId, idOf(eventId)),
      ),
    );
  return { ...totals!, totalTokens: totals!.prompt + totals!.completion };
}
