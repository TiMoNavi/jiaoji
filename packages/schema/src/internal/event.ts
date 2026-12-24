/** 活动（event）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { Uuid } from "../common";
import { EventContext } from "../lens";
import { method, query } from "./common";

export const EVENT_INTERNAL = {
  /** 两个人都已入场的一场活动 */
  sharedEvent: query(z.object({ a: Uuid, b: Uuid }), z.object({ event_id: Uuid.nullable() })),
  /** 本场已入场的成员 */
  activeMembers: query(z.object({ event_id: Uuid }), z.object({ ids: z.array(Uuid) })),
  /** 这个人在这场活动里的身份；不在本场（或还没通过审批）为 null */
  role: query(
    z.object({ event_id: Uuid, user_id: Uuid }),
    z.object({ role: z.enum(["organizer", "member"]).nullable() }),
  ),
  /** 找人默认用哪一场 */
  matchEvent: query(z.object({ user_id: Uuid }), z.object({ event_id: Uuid.nullable() })),
  context: query(z.object({ event_id: Uuid }), z.object({ context: EventContext.nullable() })),
  /** 画像访谈默认跟哪一场（还没结束的） */
  currentEvent: query(z.object({ user_id: Uuid }), z.object({ event_id: Uuid.nullable() })),
  /** 注册时带的邀请码：identity 请 event 把人加进活动 */
  join: method(z.object({ user_id: Uuid, code: z.string() }), z.object({ state: z.string() })),
};
