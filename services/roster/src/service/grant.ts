import type { RosterEvent } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq, isNull } from "drizzle-orm";
import { entries } from "../db";
import { rosterTransaction } from "./locking";
import type { RosterRuntime } from "./runtime";
import type { Duty, Entry, Transaction } from "./types";

export async function checkApplicant(runtime: RosterRuntime, event: RosterEvent, userId: string) {
  if (event.status !== "published") throw new AppError("not_found", "活动尚未发布");
  if (event.ends_at && Date.parse(event.ends_at) < runtime.clock().getTime()) {
    throw new AppError("gone", "活动已经结束");
  }
  const { member } = await runtime.signups.membership({ event_id: event.id, user_id: userId });
  if (member?.state === "removed") throw new AppError("forbidden", "主办方已经把你移出这场活动");
  return member?.state;
}

export interface Ownership {
  entry: Entry;
  previous?: Entry;
  admits: boolean;
  duties: Duty[];
}

export async function reserve(tx: Transaction, entry: Entry, userId: string, claimedAt: Date) {
  const sameClaimant = entry.claimedBy
    ? eq(entries.claimedBy, entry.claimedBy)
    : isNull(entries.claimedBy);
  const sameAttempt = entry.claimedAt
    ? eq(entries.claimedAt, entry.claimedAt)
    : isNull(entries.claimedAt);
  const [reserved] = await tx
    .update(entries)
    .set({ status: "claimed", claimedBy: userId, claimedAt })
    .where(
      and(eq(entries.id, entry.id), eq(entries.status, entry.status), sameClaimant, sameAttempt),
    )
    .returning();
  if (!reserved) throw new AppError("conflict", "这行名单已变动，请刷新后重试");
  return reserved;
}

// 只有报名明确失败才归还这次占用的行，不覆盖之后的处理结果。
async function restore(runtime: RosterRuntime, entry: Entry, previous: Entry) {
  await rosterTransaction(runtime, entry.eventId, async (tx) => {
    await tx
      .update(entries)
      .set({
        status: previous.status,
        claimedBy: previous.claimedBy,
        claimedAt: previous.claimedAt,
      })
      .where(
        and(
          eq(entries.id, entry.id),
          eq(entries.status, "claimed"),
          eq(entries.claimedBy, entry.claimedBy!),
          eq(entries.claimedAt, entry.claimedAt!),
        ),
      );
  });
}

export async function grant(
  runtime: RosterRuntime,
  userId: string,
  state: string | undefined,
  claim: Ownership,
) {
  const { entry, previous, admits, duties } = claim;
  if (!admits || (state === "active" && !previous)) return state === "active";
  const applicant = { event_id: entry.eventId, user_id: userId };
  try {
    // 已核验过或退出后回来，只给普通身份，不能恢复已撤下的职责。
    await runtime.signups.admit({
      ...applicant,
      duties: previous && state !== "left" ? duties : [],
    });
  } catch (error) {
    if (previous) await restore(runtime, entry, previous);
    throw error;
  }
  const { member } = await runtime.signups.membership(applicant);
  return member?.state === "active";
}
