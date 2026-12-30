import type { SignupRuntime } from "./runtime";
import { memberEvents, visibleJoinedAt } from "./members";
import { ended, gate } from "./access";
import { eventMembers } from "../db";
import { eq } from "drizzle-orm";

/**
 * 画像访谈默认跟的那场：自己在场并且**还没结束**的（最近创建的优先）。
 * 活动结束后画像照样能做，只是不再带这场活动的信息。
 */
export async function currentEventId(
  runtime: SignupRuntime,
  userId: string,
): Promise<string | null> {
  const { clock } = runtime;

  return (await memberEvents(runtime, userId)).find((e) => !ended(e, clock()))?.id ?? null;
}

/** 找人所对应的活动：优先还没结束的；都结束了就用最近的一场 */
export async function matchEventId(runtime: SignupRuntime, userId: string): Promise<string | null> {
  const { clock } = runtime;

  const all = await memberEvents(runtime, userId);
  return (all.find((e) => !ended(e, clock())) ?? all[0])?.id ?? null;
}

/** 统计和导出：报过名的每个人（退出和移出的也算在记录里） */
export async function report(runtime: SignupRuntime, eventId: string) {
  const { db } = runtime;

  const event = await gate(runtime, eventId);
  const rows = await db.select().from(eventMembers).where(eq(eventMembers.eventId, eventId));
  return {
    title: event?.title ?? "",
    members: rows.map((row) => ({
      id: row.userId,
      state: row.state,
      organizer: row.role === "organizer",
      duties: row.duties,
      joined_at: visibleJoinedAt(row),
    })),
  };
}
