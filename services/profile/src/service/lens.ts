import type { ProfileRuntime } from "./runtime";
import { builderSessions } from "../db";
import { eq } from "drizzle-orm";
import type { ChecklistState, LensConfig } from "@jiaoji/schema";
import { checklistOf, defaultLens } from "../model";
import type { Draft } from "./types";
import type { UserCard } from "@jiaoji/server";

/** 活动已经结束了吗（结束后画像照样能做，只是不再带这场活动的信息） */
const endedEvent = (runtime: ProfileRuntime, found: { ends_at?: string | undefined } | null) => {
  const { clock } = runtime;
  return Boolean(found?.ends_at && Date.parse(found.ends_at) < clock().getTime());
};

async function eventFor(runtime: ProfileRuntime, sessionEventId: string | null, userId: string) {
  const { options } = runtime;

  const eventId = sessionEventId ?? (await options.defaultEvent?.(userId)) ?? null;
  const found = eventId && options.eventContext ? await options.eventContext(eventId) : null;
  return { eventId, event: found && !endedEvent(runtime, found) ? found : null };
}

/**
 * 这个人的画像用哪个镜头。事务里不能再去查别的服务（活动）：那会在事务占着连接时再要一个连接，
 * 并发一多连接池就会互相等死。所以要先在事务外 `prefetchLens`，事务里把结果传进来直接用。
 */
export async function prefetchLens(runtime: ProfileRuntime, userId: string) {
  const { db, identity } = runtime;

  const [row] = await db
    .select({ eventId: builderSessions.eventId })
    .from(builderSessions)
    .where(eq(builderSessions.userId, userId));
  const sessionEventId = row?.eventId ?? null;
  const [event, user] = await Promise.all([
    eventFor(runtime, sessionEventId, userId),
    identity.card(userId),
  ]);
  return { sessionEventId, user, ...event };
}

export async function lensFor(
  runtime: ProfileRuntime,
  userId: string,
  session: typeof builderSessions.$inferSelect,
  prefetched?: Awaited<ReturnType<typeof prefetchLens>>,
) {
  // 事务外算好的结果还对得上这个会话（没有被别处改过活动）就直接用，否则现查一次
  const { eventId, event } =
    prefetched && prefetched.sessionEventId === (session.eventId ?? null)
      ? prefetched
      : await eventFor(runtime, session.eventId ?? null, userId);
  const lens: LensConfig = event?.profile.lens ?? defaultLens();
  return { eventId: event ? eventId : null, event, lens };
}

export function checklistFor(
  draft: Draft,
  session: typeof builderSessions.$inferSelect,
  lens: LensConfig,
  user: UserCard | null,
): ChecklistState {
  return checklistOf({
    lens,
    stage: session.stage,
    facts: [...draft.rows.values()],
    contactOpened: session.contactOpened,
    hasPhoto: Boolean(user?.avatarUpdatedAt),
  });
}
