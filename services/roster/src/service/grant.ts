import type { RosterEvent, RosterMethod } from "@jiaoji/schema";
import { needsRegistration, revokeClearance } from "../forms/clearance";
import { AppError } from "@jiaoji/server";
import { assertAvailable, commit, markClaimed, release, reserve } from "./reservations";
import type { RosterRuntime } from "./runtime";
import type { Duty, Entry, Transaction } from "./types";

export async function memberState(runtime: RosterRuntime, eventId: string, userId: string) {
  const { member } = await runtime.signups.membership({
    event_id: eventId.toLowerCase(),
    user_id: userId.toLowerCase(),
  });
  if (member && member.event_id.toLowerCase() !== eventId.toLowerCase())
    throw new AppError("not_found", "活动不存在");
  if (member?.state === "removed") {
    await revokeClearance(runtime.db, eventId, userId);
    throw new AppError("forbidden", "主办方已经把你移出这场活动");
  }
  return member?.state;
}

export async function checkApplicant(runtime: RosterRuntime, event: RosterEvent, userId: string) {
  if (event.status !== "published") throw new AppError("not_found", "活动尚未发布");
  if (event.ends_at && Date.parse(event.ends_at) <= runtime.clock().getTime()) {
    throw new AppError("gone", "活动已经结束");
  }
  if (event.admissions_closed) throw new AppError("conflict", "本场活动已停止报名，请联系主办方");
  return memberState(runtime, event.id, userId);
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
}

type Admission = Awaited<ReturnType<typeof reserve>> & { duties: Duty[] };
export interface Ownership {
  entry: Entry;
  admission?: Admission;
  registrationRequired?: boolean;
}

// 只填资料的归属可立即确认。需要远程入场时先占用，名单行仍然保持原状。
export async function prepareGrant(tx: Transaction, request: Request): Promise<Ownership> {
  const { entry, userId, now, admits, state, duties } = request;
  if (!admits || (state === "active" && entry.status === "claimed")) {
    await assertAvailable(tx, entry.eventId, now, { entryId: entry.id, userId });
    return {
      entry: entry.status === "claimed" ? entry : await markClaimed(tx, entry, userId, now),
    };
  }
  if (state !== "active" && (await needsRegistration(tx, request))) {
    return { entry, registrationRequired: true };
  }
  const held = await reserve(tx, entry, userId, now);
  const returning = entry.status === "claimed" || state === "left";
  return { entry, admission: { ...held, duties: returning ? [] : duties } };
}

class UnverifiedAdmission extends AppError {
  constructor() {
    super("unavailable", "暂时无法核实入场结果，请稍后刷新并重新核验");
  }
}

async function requestAdmission(runtime: RosterRuntime, admission: Admission, alreadyIn: boolean) {
  // 超时后若实际已经入场，只需补写归属，不能重复授予先前的职责。
  if (admission.recovering && alreadyIn) return "accepted";
  const { eventId, userId } = admission.reservation;
  try {
    await runtime.signups.admit({ event_id: eventId, user_id: userId, duties: admission.duties });
    return "accepted";
  } catch (error) {
    if (error instanceof AppError) {
      if (error.code === "unavailable") return "unavailable";
      throw error;
    }
    // 应答可能丢失。先用同一账号复核，不能直接再发一次入场请求。
    return "interrupted";
  }
}

async function confirmedState(runtime: RosterRuntime, admission: Admission) {
  const { eventId, userId } = admission.reservation;
  try {
    return await memberState(runtime, eventId, userId);
  } catch (error) {
    if (error instanceof AppError && error.code === "forbidden") throw error;
    throw new UnverifiedAdmission();
  }
}

export async function grant(
  runtime: RosterRuntime,
  state: string | undefined,
  { entry, admission }: Ownership,
) {
  if (!admission) return state === "active";
  const { reservation } = admission;
  try {
    const reply = await requestAdmission(runtime, admission, state === "active");
    const actual = await confirmedState(runtime, admission);
    if (actual !== "active") {
      if (reply === "interrupted") throw new UnverifiedAdmission();
      if (reply === "unavailable")
        throw new AppError("unavailable", "暂未收到入场确认，请稍后重新核验");
      throw new AppError("conflict", "本次入场尚未生效，请稍后重新核验");
    }
  } catch (error) {
    // 应答未定或复核中断时保留标记，以便下次区分入场成功和从未入场。
    if (!(error instanceof UnverifiedAdmission)) await release(runtime, reservation);
    if (error instanceof AppError && error.code === "forbidden")
      await revokeClearance(runtime.db, reservation.eventId, reservation.userId);
    throw error;
  }
  await commit(runtime, reservation, entry);
  return true;
}
