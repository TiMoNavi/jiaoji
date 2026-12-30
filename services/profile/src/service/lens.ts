import type { ProfileRuntime } from "./runtime";
import { builderSessions } from "../db";
import { eq } from "drizzle-orm";
import type { ChecklistState, LensConfig } from "@jiaoji/schema";
import { checklistOf, defaultLens } from "../model";
import type { Draft } from "./types";
import { AppError, type UserCard } from "@jiaoji/server";
import { selectedEvent, confirmSelection } from "./event";

async function currentBinding(runtime: ProfileRuntime, userId: string) {
  const [row] = await runtime.db
    .select({ eventId: builderSessions.eventId })
    .from(builderSessions)
    .where(eq(builderSessions.userId, userId));
  return row?.eventId ?? null;
}

async function eventFor(runtime: ProfileRuntime, sessionEventId: string | null, userId: string) {
  if (runtime.selection) {
    if (runtime.selection.userId !== userId) throw new AppError("forbidden", "请重新登录");
    return runtime.selection;
  }
  const id = sessionEventId ?? (await runtime.options.defaultEvent?.(userId));
  return id ? selectedEvent(runtime, userId, id, false) : { userId, event: null };
}

/** 活动只属于本次请求。另一个标签页或访谈不能改写当前选择。 */
export async function selectRuntime(
  runtime: ProfileRuntime,
  userId: string,
  eventId?: string,
  admissionId?: string,
): Promise<ProfileRuntime> {
  const selection = eventId
    ? await selectedEvent(runtime, userId, eventId, true, admissionId)
    : await eventFor(runtime, await currentBinding(runtime, userId), userId);
  return { ...runtime, selection };
}

/**
 * 这个人的画像用哪个镜头。事务里不能再去查别的服务（活动）：那会在事务占着连接时再要一个连接，
 * 并发一多连接池就会互相等死。所以要先在事务外 `prefetchLens`，事务里把结果传进来直接用。
 */
export async function prefetchLens(runtime: ProfileRuntime, userId: string) {
  const { identity } = runtime;
  const sessionEventId = runtime.selection ? null : await currentBinding(runtime, userId);
  const [event, user] = await Promise.all([
    eventFor(runtime, sessionEventId, userId),
    identity.card(userId),
  ]);
  await confirmSelection(runtime, event);
  return { sessionEventId, user, ...event };
}

export async function lensFor(
  runtime: ProfileRuntime,
  userId: string,
  session: typeof builderSessions.$inferSelect,
  prefetched?: Awaited<ReturnType<typeof prefetchLens>>,
) {
  if (prefetched && !runtime.selection && prefetched.sessionEventId !== session.eventId) {
    throw new AppError("conflict", "当前活动已变更，请刷新后重试");
  }
  const { event } = prefetched ?? (await eventFor(runtime, session.eventId, userId));
  const lens: LensConfig = event?.profile.lens ?? defaultLens();
  return { eventId: event?.id ?? null, event, lens };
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
