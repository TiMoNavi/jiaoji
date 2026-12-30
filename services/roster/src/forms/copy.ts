import type { Db } from "@jiaoji/db";
import type { InternalApi, ROSTER_INTERNAL } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { isCreator } from "../service/access";
import type { RosterDeps } from "../service/types";
import { copyRegistrationForm } from "./storage";

export interface CopyAuthority {
  events: Pick<RosterDeps["events"], "brief"> & Partial<Pick<RosterDeps["events"], "lockedBrief">>;
  signups: Pick<RosterDeps["signups"], "membership">;
}

type CopyInput = Parameters<InternalApi<typeof ROSTER_INTERNAL>["copyRegistrationForm"]>[0];

// standing 会把管理员也标为 organizer。复制须查原始身份，不能只看管理权。
async function ownedEvent(authority: CopyAuthority, eventId: string, userId: string) {
  const [{ member }, { event }] = await Promise.all([
    authority.signups.membership({ event_id: eventId, user_id: userId }),
    authority.events.brief({ event_id: eventId }),
  ]);
  if (
    member?.event_id.toLowerCase() !== eventId ||
    member.role !== "organizer" ||
    member.state !== "active"
  ) {
    throw new AppError("forbidden", "只有两场活动的创建者可以复制报名题");
  }
  if (event?.id.toLowerCase() !== eventId)
    throw new AppError("not_found", "找不到对应活动，请刷新");
  return event;
}

export async function copyToDraft(db: Db, authority: CopyAuthority | undefined, input: CopyInput) {
  const lockedBrief = authority?.events.lockedBrief;
  if (!authority || !lockedBrief)
    throw new AppError("unavailable", "暂时无法核对创建者身份，请稍后重试");
  const sourceId = input.source_event_id.toLowerCase();
  const targetId = input.event_id.toLowerCase();
  const userId = input.user_id.toLowerCase();
  if (sourceId === targetId) throw new AppError("conflict", "请选择另一场活动的草稿");
  const [, target] = await Promise.all([
    ownedEvent(authority, sourceId, userId),
    ownedEvent(authority, targetId, userId),
  ]);
  if (target.status !== "draft") throw new AppError("conflict", "只能向活动草稿复制报名题");
  await copyRegistrationForm(db, sourceId, targetId, async (tx) => {
    const current = await lockedBrief(tx, targetId);
    if (current.id.toLowerCase() !== targetId || current.status !== "draft")
      throw new AppError("conflict", "目标草稿已变更，请回到原活动核对");
    if (!(await isCreator(authority.signups, tx, targetId, userId)))
      throw new AppError("forbidden", "只有创建者可以复制报名题");
  });
  return {};
}
