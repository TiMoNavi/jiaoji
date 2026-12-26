import { AppError } from "@jiaoji/server";
import { manager } from "../service/access";
import type { RosterRuntime } from "../service/runtime";
import type { FormActor, FormReader } from "./access";
import { revokeClearance } from "./clearance";

const invalidEvent = () => new AppError("not_found", "活动或邀请已失效，请重新打开本场邀请");

export async function organizer(runtime: RosterRuntime, actor: FormActor): Promise<FormReader> {
  await manager(runtime, actor.user_id, actor.event_id);
  const { event } = await runtime.events.brief({ event_id: actor.event_id });
  if (event?.id.toLowerCase() !== actor.event_id) throw invalidEvent();
  return { ...actor, role: "organizer" };
}

function invitation(header?: string) {
  const code = header?.trim();
  if (!code || code.length > 20) throw invalidEvent();
  return { invite_code: code };
}

export async function applicant(runtime: RosterRuntime, actor: FormActor, invite?: string) {
  const { member } = await runtime.signups.membership(actor);
  if (member && member.event_id.toLowerCase() !== actor.event_id) throw invalidEvent();
  if (member?.state === "removed") {
    await revokeClearance(runtime.db, actor.event_id, actor.user_id);
    throw new AppError("forbidden", "主办方已经把你移出这场活动");
  }
  const applied = member?.state === "active" || member?.state === "pending";
  if (member && !applied && member.state !== "left") throw invalidEvent();
  const query = applied ? { event_id: actor.event_id } : invitation(invite);
  const { event } = await runtime.events.brief(query);
  if (event?.id.toLowerCase() !== actor.event_id || event.status !== "published")
    throw invalidEvent();
  if (event.ends_at !== null && !(Date.parse(event.ends_at) > runtime.clock().getTime())) {
    throw new AppError("gone", "活动已经结束，请联系主办方");
  }
  return actor;
}
