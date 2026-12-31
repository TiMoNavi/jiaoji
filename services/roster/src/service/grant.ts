import type { RosterEvent, RosterMethod } from "@jiaoji/schema";
import { checkClearance, needsRegistration, revokeClearance } from "../forms/clearance";
import { AppError } from "@jiaoji/server";
import { markClaimed } from "./ownership";
import type { RosterRuntime } from "./runtime";
import type { Duty, Entry, Transaction } from "./types";

export async function memberState(
  runtime: RosterRuntime,
  eventId: string,
  userId: string,
  tx?: Transaction,
) {
  const { member } = await runtime.signups.membership(
    {
      event_id: eventId.toLowerCase(),
      user_id: userId.toLowerCase(),
    },
    tx,
  );
  if (member && member.event_id.toLowerCase() !== eventId.toLowerCase())
    throw new AppError("not_found", "活动不存在");
  if (member?.state === "removed") {
    if (!tx) await revokeClearance(runtime.db, eventId, userId);
    throw new AppError("forbidden", "主办方已经把你移出这场活动");
  }
  return member?.state;
}

export async function checkApplicant(
  runtime: RosterRuntime,
  event: RosterEvent,
  userId: string,
  tx?: Transaction,
) {
  if (event.status !== "published") throw new AppError("not_found", "活动尚未发布");
  if (event.ends_at && Date.parse(event.ends_at) <= runtime.clock().getTime()) {
    throw new AppError("gone", "活动已经结束");
  }
  if (event.admissions_closed) throw new AppError("conflict", "本场活动已停止报名，请联系主办方");
  return memberState(runtime, event.id, userId, tx);
}

interface Request {
  entry: Entry;
  userId: string;
  now: Date;
  admits: boolean;
  state: string | undefined;
  duties: Duty[];
  method: RosterMethod;
  applicationId?: string;
  managerApproval?: true;
}

export interface Ownership {
  entry: Entry;
  admitted: boolean;
  registrationRequired?: boolean;
}

// 核验通过但答题未完时只保存核验结果，待提交后本人仍可继续。其余情况和成员记录一起提交。
export async function grant(
  runtime: RosterRuntime,
  tx: Transaction,
  request: Request,
): Promise<Ownership> {
  const { entry, userId, now, admits, state, duties } = request;
  const active = state === "active";
  const previous = await checkClearance(tx, request);
  if (admits && !active && (await needsRegistration(tx, request, previous))) {
    return { entry, registrationRequired: true, admitted: false };
  }
  const recovered = active && entry.legacyAdmissionUserId === userId.toLowerCase();
  if (admits && !recovered && (!active || entry.status !== "claimed")) {
    const returning = entry.status === "claimed" || state === "left";
    await runtime.signups.admit(
      {
        event_id: entry.eventId,
        user_id: userId,
        duties: returning ? [] : duties,
      },
      tx,
    );
    if ((await memberState(runtime, entry.eventId, userId, tx)) !== "active")
      throw new AppError("conflict", "本次入场尚未生效，请稍后重新核验");
  }
  const owned = entry.status === "claimed" ? entry : await markClaimed(tx, entry, userId, now);
  return { entry: owned, admitted: active || admits };
}
