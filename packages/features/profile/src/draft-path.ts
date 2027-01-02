import { Uuid } from "@jiaoji/schema";

/** 画像属于本人，场次只用于访谈问题和清单。不同读者的预览有独立的查询约束。 */
export function draftPath(action: string, eventId?: string) {
  const path = "/me/profile/" + action;
  if (eventId === undefined) return path;
  const id = Uuid.safeParse(eventId);
  if (!id.success) throw new Error("活动编号不正确，请从活动主页重新进入。");
  return path + "?event_id=" + id.data.toLowerCase();
}
