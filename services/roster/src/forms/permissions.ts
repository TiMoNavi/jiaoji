import type { Membership } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { manager } from "../service/access";
import type { RosterRuntime } from "../service/runtime";
import type { Transaction } from "../service/types";
import type { FormActor, FormReader } from "./access";
import { revokeClearance } from "./clearance";

const invalidEvent = () => new AppError("not_found", "活动或邀请已失效，请重新打开本场邀请");

export type FormManager = FormReader & { deadline: number };

export async function organizer(runtime: RosterRuntime, actor: FormActor): Promise<FormManager> {
  const deadline = await manager(runtime, actor.user_id, actor.event_id);
  return { ...actor, role: "organizer", deadline };
}

function invitation(header?: string) {
  const code = header?.trim();
  if (!code || code.length > 20) throw invalidEvent();
  return { invite_code: code };
}

export type Applicant = FormActor & {
  invite?: string;
  historyOnly: boolean;
  mayCorrect: boolean;
  state: string | null;
};
export const stopped = () => new AppError("conflict", "本场活动已停止报名，只可查看本人已交的答卷");

// 被拒、撤回与实际入场后退出都是 left，旧场也可能只知道曾经入场而没有日期。
export function mayCorrect(
  member: (Membership & { has_joined?: boolean }) | null,
  eventId: string,
) {
  return (
    member?.event_id.toLowerCase() === eventId &&
    member.state === "left" &&
    !member.has_joined &&
    member.joined_at === null
  );
}

export async function applicant(
  runtime: RosterRuntime,
  actor: FormActor,
  mode: "read" | "write",
  invite?: string,
  locked?: { tx: Transaction; historyOnly: boolean },
): Promise<Applicant> {
  const { member } = await runtime.signups.membership(actor, locked?.tx);
  if (member && member.event_id.toLowerCase() !== actor.event_id) throw invalidEvent();
  if (member?.state === "removed") {
    if (!locked) await revokeClearance(runtime.db, actor.event_id, actor.user_id);
    throw new AppError("forbidden", "主办方已经把你移出这场活动");
  }
  const applied = member && ["active", "pending", "waitlisted"].includes(member.state);
  if (member && !applied && member.state !== "left") throw invalidEvent();
  const code = applied ? undefined : invitation(invite).invite_code;
  const query = code ? { invite_code: code } : { event_id: actor.event_id };
  const event = locked
    ? await runtime.events.lockedBrief(locked.tx, actor.event_id, code)
    : (await runtime.events.brief({ ...query, admission: true })).event;
  if (event?.id.toLowerCase() !== actor.event_id || event.status !== "published")
    throw invalidEvent();
  if (event.ends_at !== null && !(Date.parse(event.ends_at) > runtime.clock().getTime())) {
    throw new AppError("gone", "活动已经结束，请联系主办方");
  }
  const historyOnly = event.admissions_closed === true || locked?.historyOnly === true;
  if (historyOnly && mode === "write") throw stopped();
  return {
    ...actor,
    invite: code,
    state: member?.state ?? null,
    historyOnly,
    mayCorrect: !historyOnly && mayCorrect(member, actor.event_id),
  };
}

// 等锁时可能已经取消、撤回、换掉邀请或被移出。外部账号核对得到的停报状态不能被本地快照解除。
export function lockedApplicant(
  runtime: RosterRuntime,
  tx: Transaction,
  { event_id, user_id, invite, historyOnly }: Applicant,
  mode: "read" | "write",
) {
  return applicant(runtime, { event_id, user_id }, mode, invite, { tx, historyOnly });
}
