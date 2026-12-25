/** 活动（event）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { Uuid } from "../common";
import { EventContext } from "../lens";
import { ActivityOrganizerOutput } from "../mcp/activity";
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
  /** 活动板块用：这个人在本场能做什么。不在本场为 null；创建者在草稿阶段也算 */
  standing: query(
    z.object({ event_id: Uuid, user_id: Uuid }),
    z.object({
      standing: z
        .object({
          role: z.enum(["organizer", "member"]),
          participant: z.boolean(),
          onsite: z.boolean(),
        })
        .nullable(),
    }),
  ),
  /** 本场已入场的人和他们的身份（organizer 是创建者） */
  roster: query(
    z.object({ event_id: Uuid }),
    z.object({
      members: z.array(z.object({ id: Uuid, role: z.enum(["organizer", "member"]) })),
    }),
  ),
  /** 主办方信息，按提问的人裁剪 */
  hosts: query(z.object({ user_id: Uuid, event_id: Uuid }), ActivityOrganizerOutput),
  /** 找人默认用哪一场 */
  matchEvent: query(z.object({ user_id: Uuid }), z.object({ event_id: Uuid.nullable() })),
  context: query(z.object({ event_id: Uuid }), z.object({ context: EventContext.nullable() })),
  /** 画像访谈默认跟哪一场（还没结束的） */
  currentEvent: query(z.object({ user_id: Uuid }), z.object({ event_id: Uuid.nullable() })),
  /** 统计和导出用。调用方先用 standing 确认提问的人是主办方 */
  report: query(
    z.object({ event_id: Uuid }),
    z.object({
      title: z.string(),
      members: z.array(
        z.object({
          id: Uuid,
          state: z.string(),
          organizer: z.boolean(),
          duties: z.array(z.string()),
          joined_at: z.string().nullable(),
        }),
      ),
    }),
  ),
  /** 名单服务用：按邀请码（只认已发布的）或编号查活动 */
  brief: query(
    z.object({ event_id: Uuid.optional(), invite_code: z.string().max(20).optional() }),
    z.object({
      event: z.object({ id: Uuid, title: z.string(), ends_at: z.string().nullable() }).nullable(),
    }),
  ),
  /** 按主办方的名单入场：不走审批和名额限制，角色并到已有的上面 */
  admit: method(
    z.object({
      event_id: Uuid,
      user_id: Uuid,
      duties: z.array(z.enum(["staff", "judge", "guest"])),
    }),
    z.object({}),
  ),
  /** 注册时带的邀请码：identity 请 event 把人加进活动 */
  join: method(z.object({ user_id: Uuid, code: z.string() }), z.object({ state: z.string() })),
};
