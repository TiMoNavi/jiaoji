import { api } from "@jiaoji/api-client";
import { CreateEventNeed, EventNeed, OwnNeeds, type NeedVisibility } from "@jiaoji/schema";
import { verifyOwner } from "./context";
import type { ReturningMember } from "./answer-state";

const path = (member: ReturningMember) => "/match/events/" + member.eventId + "/needs";
export async function needOffer(member: ReturningMember) {
  await verifyOwner(member.userId);
  const result = OwnNeeds.safeParse(
    await api(path(member), "GET", undefined, AbortSignal.timeout(15_000)),
  );
  if (!result.success) throw new Error("暂时读不到本场需要，请重试或进入活动。");
  const { writable, items, default_visibility } = result.data;
  if (!writable || items.some((item) => item.status === "active")) return null;
  return default_visibility;
}

export type NewNeed = { text: string; visibility: NeedVisibility; request_id: string };

export async function sendNeed(member: ReturningMember, need: NewNeed) {
  const parsed = CreateEventNeed.safeParse({ ...need, expires_at: null, category: null });
  if (!parsed.success) throw new Error("请写 1–300 字，不要填写联系方式。");
  if (!(await needOffer(member)))
    throw new Error("这场已经填写过或已结束。已保留原内容，可以直接进入活动。");
  const response = await api(path(member), "POST", parsed.data, AbortSignal.timeout(15_000));
  const item = EventNeed.safeParse(response);
  if (
    !item.success ||
    item.data.status !== "active" ||
    item.data.text !== parsed.data.text ||
    item.data.visibility !== need.visibility
  ) {
    throw new Error("本场需要可能已经更新，请进入活动后核对内容和可见范围。");
  }
}
