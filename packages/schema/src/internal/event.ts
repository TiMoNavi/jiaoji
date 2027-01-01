/** 活动（event）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { EventAccessFlags } from "../extension-contracts";
import { IsoDateTime, Uuid } from "../common";
import {
  EventArtwork,
  EventInfo,
  EventCancellation,
  EventSettings,
  EventStatus,
  JoinPolicy,
  OwnedEvent,
  PublicEvent,
} from "../event";
import { EventContext, EventPhase, EventProfile } from "../lens";
import { EventTemplateId } from "../phase-guide";
import { ActivityOrganizerOutput } from "../mcp/activity";
import { Done, method, query } from "./common";
import { NOTIFICATION_TARGET } from "./notify";

/** 报名服务判断能不能报名、名额和截止时间时要看的几项 */
export const EventGate = z.object({
  entrances: EventAccessFlags.optional(),
  id: Uuid,
  title: z.string(),
  status: z.string(),
  invite_code: z.string().nullable(),
  join_policy: z.string(),
  people_visibility: z.string(),
  registration_paused: z.boolean(),
  /** 创建者注销后停止所有新入场，包含名单和审批。早期活动仅有普通暂停。 */
  admissions_closed: z.boolean().optional(),
  join_deadline: z.string().nullable(),
  capacity: z.number().nullable(),
  starts_at: IsoDateTime.nullish(),
  time_pending: z.boolean().optional(),
  untimed: z.boolean().optional(),
  waitlist_enabled: z.boolean().optional(),
  template_id: EventTemplateId.nullish(),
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
  admissions_closed: z.boolean().optional(),
});
export type RosterEvent = z.infer<typeof RosterEvent>;

/** 只供本人首页拼装。不传面向人群、邀请码、名单和镜头。 */
export const HomeEvent = z.strictObject({
  artwork: EventArtwork.optional(),
  status: EventStatus.optional(),
  cancellation: EventCancellation.optional(),
  id: Uuid,
  info: EventInfo,
  settings: EventSettings,
  announcement: z.string(),
  as_of: IsoDateTime,
  ended: z.boolean(),
  phases: EventProfile.shape.phases,
  current_phase: EventPhase.shape.id.nullable(),
  phase_version: z.int().nonnegative(),
  phase_gap: z.boolean(),
  next_phase_at: IsoDateTime.nullable(),
  time_zone: z.string().min(1).max(80),
  template_id: EventTemplateId.nullish(),
});
export type HomeEvent = z.infer<typeof HomeEvent>;

const viewer = z.strictObject({ user_id: Uuid, event_id: Uuid });
const currentPoster = z.object({ poster_id: Uuid.nullable() });

export const RetentionPageRequest = z.strictObject({
  cursor: Uuid.optional(),
  limit: z.int().min(1).max(100),
});
export type RetentionPageRequest = z.infer<typeof RetentionPageRequest>;

export const RetentionPage = z.strictObject({
  items: z.array(z.strictObject({ event_id: Uuid, ends_at: IsoDateTime })).max(100),
  next_cursor: Uuid.nullable(),
});
export type RetentionPage = z.infer<typeof RetentionPage>;

/** 只有对话组可提交。本人会话由对话组核对，活动组另核对管理权。 */
export const EVENT_CHAT_INTERNAL = {
  chatAccess: query(viewer, Done),
  createChatDraft: method(z.strictObject({ user_id: Uuid }), z.strictObject({ event_id: Uuid })),
  chat: method(
    viewer.extend({
      conversation_id: Uuid,
      decision: z.strictObject({ id: Uuid, apply: z.boolean() }).optional(),
    }),
    OwnedEvent,
  ),
};

export const EVENT_INTERNAL = {
  /** 仅供清理任务，按编号分页读取结束满 30 天的活动。 */
  retentionDue: query(RetentionPageRequest, RetentionPage),
  /** 核实公告、举报处理结果或导出提醒对收件人是否仍可见。 */
  notificationTarget: NOTIFICATION_TARGET,
  /** 已发布且本人仍在场，才返回本场信息与当前时段。 */
  memberHome: query(viewer, z.object({ event: HomeEvent.nullable() })),
  /** 只读当前海报。草稿仅允许管理者，发布后允许已入场成员。 */
  readPoster: query(viewer, currentPoster),
  /** 凭邀请码取已发布活动的公开内容；码无效为 null */
  invite: query(z.object({ code: z.string().max(20) }), z.object({ invite: Invite.nullable() })),
  /** 当前海报。提问的人不能管理这场活动时按活动不存在处理 */
  poster: query(viewer, currentPoster),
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
  /** 名单服务用。仅核验、批准和本人答卷传 admission，管理及清理不依赖账号查询。 */
  brief: query(
    z.object({
      event_id: Uuid.optional(),
      invite_code: z.string().max(20).optional(),
      admission: z.literal(true).optional(),
    }),
    z.object({
      event: RosterEvent.nullable(),
    }),
  ),
};
