/** 活动（event）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { Uuid } from "../common";
import { EventStatus, JoinPolicy, OwnedEvent, PublicEvent } from "../event";
import { EventContext } from "../lens";
import { ActivityOrganizerOutput } from "../mcp/activity";
import { method, query } from "./common";
import { NOTIFICATION_TARGET } from "./notify";

/** 报名服务判断能不能报名、名额和截止时间时要看的几项 */
export const EventGate = z.object({
  id: Uuid,
  title: z.string(),
  status: z.string(),
  invite_code: z.string().nullable(),
  join_policy: z.string(),
  people_visibility: z.string(),
  registration_paused: z.boolean(),
  join_deadline: z.string().nullable(),
  capacity: z.number().nullable(),
  ends_at: z.string().nullable(),
  created_at: z.string(),
});
export type EventGate = z.infer<typeof EventGate>;

/** 邀请页上活动这一侧的内容；不含面向人群。报名情况分享服务另问 signup */
const Invite = PublicEvent.omit({ full: true, viewer: true }).extend({ id: Uuid });

const RosterEvent = z.object({
  id: Uuid,
  title: z.string(),
  ends_at: z.string().nullable(),
  join_policy: JoinPolicy,
  status: EventStatus,
});
export type RosterEvent = z.infer<typeof RosterEvent>;

export const EVENT_INTERNAL = {
  /** 核实公告、广场举报处理结果对收件人是否仍可见。 */
  notificationTarget: NOTIFICATION_TARGET,
  /** 报名服务用最新的活动设置处理一次申请。变更规则时须重查途中完成的申请。 */
  beginJoin: method(
    z.object({ invite_code: z.string().max(20) }),
    z.object({ token: Uuid, event: EventGate.nullable() }),
  ),
  finishJoin: method(z.object({ token: Uuid }), z.object({})),
  /** 凭邀请码取已发布活动的公开内容；码无效为 null */
  invite: query(z.object({ code: z.string().max(20) }), z.object({ invite: Invite.nullable() })),
  /** 当前海报。提问的人不能管理这场活动时按活动不存在处理 */
  poster: query(
    z.object({ user_id: Uuid, event_id: Uuid }),
    z.object({ poster_id: Uuid.nullable() }),
  ),
  /** 换掉或去掉海报（图片本身归分享服务），返回原来那张的编号 */
  setPoster: method(
    z.object({ user_id: Uuid, event_id: Uuid, poster_id: Uuid.nullable() }),
    z.object({ old: Uuid.nullable(), event: OwnedEvent }),
  ),
  /** 按编号批量取，或按邀请码取一场（只认已发布的）。查不到的不返回 */
  gates: query(
    z.object({ event_ids: z.array(Uuid).optional(), invite_code: z.string().max(20).optional() }),
    z.object({ events: z.array(EventGate) }),
  ),
  /** 主办方信息，按提问的人裁剪 */
  hosts: query(z.object({ user_id: Uuid, event_id: Uuid }), ActivityOrganizerOutput),
  context: query(z.object({ event_id: Uuid }), z.object({ context: EventContext.nullable() })),
  /** 名单服务用：按邀请码（只认已发布的）或编号查活动 */
  brief: query(
    z.object({ event_id: Uuid.optional(), invite_code: z.string().max(20).optional() }),
    z.object({
      event: RosterEvent.nullable(),
    }),
  ),
  /** 短时保留本场入场设置，防止导入/删除名单和切换入场方式互相覆盖。 */
  beginRosterChange: method(
    z.object({ event_id: Uuid }),
    z.object({ token: Uuid, event: RosterEvent }),
  ),
  finishRosterChange: method(z.object({ event_id: Uuid, token: Uuid }), z.object({})),
};
