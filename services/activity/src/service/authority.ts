import { AppError } from "@jiaoji/server";
import type { EventGate } from "@jiaoji/schema";
import type { ActivityRuntime } from "./runtime";
import type { Snapshot, Transaction } from "./types";
import { readGate, viewer } from "./permissions";
import { membersOf } from "./states";

export type Participants = Pick<Snapshot, "actor" | "members">;
export type Authority = Participants & { event?: EventGate };

function checkViewer(before: Participants, after: Participants) {
  const { actor, members } = before;
  const { userId } = actor;
  if (
    actor.role !== after.actor.role ||
    actor.participant !== after.actor.participant ||
    actor.onsite !== after.actor.onsite ||
    members.roles.get(userId) !== after.members.roles.get(userId) ||
    members.admissions.get(userId) !== after.members.admissions.get(userId)
  ) {
    throw new AppError("forbidden", "你的身份或入场记录已变化，请刷新后重试");
  }
}

/** 兼任管理者的报名身份仍是成员，须分别核对职责和入场编号。 */
export async function confirmViewer(
  runtime: ActivityRuntime,
  eventId: string,
  before: Participants,
  tx?: Transaction,
) {
  const { userId } = before.actor;
  const members = await membersOf(runtime, eventId, tx);
  const actor = await viewer(runtime, eventId, userId, tx);
  if (tx && !members.admissions.has(userId)) throw new AppError("not_found", "活动不存在");
  checkViewer(before, { actor, members });
  return { actor, members };
}

/** 正式宿主在同一事务中依次锁场次、在场成员，再查职责。旧接口只在事务外调用。 */
export async function authority(
  runtime: ActivityRuntime,
  eventId: string,
  before: Participants,
  tx?: Transaction,
): Promise<Authority> {
  const event = tx
    ? await runtime.events.lockedGate!(tx, eventId)
    : await readGate(runtime, eventId);
  if (tx && event?.id.toLowerCase() !== eventId.toLowerCase())
    throw new AppError("not_found", "活动不存在");
  return { ...(await confirmViewer(runtime, eventId, before, tx)), event };
}
