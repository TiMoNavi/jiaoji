/**
 * 活动信息与活动接口的数据结构。见 docs/design/11-event-creation.md。
 *
 * 公开结构（PublicEvent）里**没有面向人群**：它只给画像 AI 和推荐 AI 使用，
 * 经 EventRead.context 读取。
 */
import { z } from "zod";
import { EventKind, IsoDateTime, Uuid } from "./common";

export const EVENT_STATUSES = ["draft", "published"] as const;
export const EventStatus = z.enum(EVENT_STATUSES);
export type EventStatus = z.infer<typeof EventStatus>;

/** open：凭邀请码直接加入；approval：主办方审批 */
export const JOIN_POLICIES = ["open", "approval"] as const;
export const JoinPolicy = z.enum(JOIN_POLICIES);
export type JoinPolicy = z.infer<typeof JoinPolicy>;

export const EVENT_ROLES = ["organizer", "member"] as const;
export const EventRole = z.enum(EVENT_ROLES);
export type EventRole = z.infer<typeof EventRole>;

export const MEMBER_STATES = ["active", "pending", "left", "removed"] as const;
export const MemberState = z.enum(MEMBER_STATES);
export type MemberState = z.infer<typeof MemberState>;

/** 邀请码字母表：去掉容易混淆的 0 O 1 I L */
export const INVITE_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const INVITE_CODE_LENGTH = 6;
export const InviteCode = z.string().regex(/^[2-9A-HJKMNP-Z]{6,8}$/);

const text = (max: number) => z.string().trim().max(max);
const line = (max: number) => z.string().trim().min(1).max(max);

export const EventHighlight = z.object({ title: line(20), text: text(80) });
export type EventHighlight = z.infer<typeof EventHighlight>;

export const EventAgendaItem = z.object({ time: line(30), title: line(60) });
export type EventAgendaItem = z.infer<typeof EventAgendaItem>;

/** 活动主页和海报上展示的内容。草稿阶段允许留空，发布时检查必填项 */
export const EventInfo = z.object({
  title: text(40),
  subtitle: text(60),
  keywords: z.array(line(10)).max(4),
  description: text(2000),
  starts_at: IsoDateTime.nullable(),
  ends_at: IsoDateTime.nullable(),
  location: text(80),
  organizer_name: text(40),
  capacity: z.int().positive().max(5000).nullable(),
  fee: text(30),
  highlights: z.array(EventHighlight).max(4),
  agenda: z.array(EventAgendaItem).max(12),
  notes: z.array(line(120)).max(8),
});
export type EventInfo = z.infer<typeof EventInfo>;

export const EMPTY_EVENT_INFO: EventInfo = {
  title: "",
  subtitle: "",
  keywords: [],
  description: "",
  starts_at: null,
  ends_at: null,
  location: "",
  organizer_name: "",
  capacity: null,
  fee: "",
  highlights: [],
  agenda: [],
  notes: [],
};

/** 主办方可以改的全部内容；创建和修改都只需传要改的字段 */
export const EventEdit = EventInfo.extend({
  kind: EventKind,
  /** 面向人群：不公开展示 */
  audience: text(200),
  join_policy: JoinPolicy,
}).partial();
export type EventEdit = z.infer<typeof EventEdit>;

/** 主办方看到的活动 */
export const OwnedEvent = z.object({
  id: Uuid,
  status: EventStatus,
  code: InviteCode.nullable(),
  kind: EventKind,
  audience: z.string(),
  join_policy: JoinPolicy,
  info: EventInfo,
  member_count: z.int().nonnegative(),
  pending_count: z.int().nonnegative(),
});
export type OwnedEvent = z.infer<typeof OwnedEvent>;

/** 凭邀请码能看到的活动。viewer 是当前访问者与这场活动的关系，未登录为 null */
export const PublicEvent = z.object({
  code: InviteCode,
  join_policy: JoinPolicy,
  info: EventInfo,
  full: z.boolean(),
  viewer: z
    .object({
      role: EventRole.nullable(),
      state: MemberState.nullable(),
      /** 只有主办方能拿到，用于进入管理页 */
      event_id: Uuid.nullable(),
    })
    .nullable(),
});
export type PublicEvent = z.infer<typeof PublicEvent>;

/** “我的活动”列表中的一项 */
export const EventSummary = z.object({
  id: Uuid,
  status: EventStatus,
  code: InviteCode.nullable(),
  title: z.string(),
  starts_at: IsoDateTime.nullable(),
  ends_at: IsoDateTime.nullable(),
  location: z.string(),
  role: EventRole,
  state: MemberState,
  member_count: z.int().nonnegative(),
});
export type EventSummary = z.infer<typeof EventSummary>;

export const MyEvents = z.object({
  organized: z.array(EventSummary),
  joined: z.array(EventSummary),
});
export type MyEvents = z.infer<typeof MyEvents>;

export const EventMember = z.object({
  user_id: Uuid,
  display_name: z.string(),
  role: EventRole,
  state: MemberState,
  joined_at: IsoDateTime.nullable(),
});
export type EventMember = z.infer<typeof EventMember>;

export const MemberAction = z.enum(["approve", "reject", "remove"]);
export type MemberAction = z.infer<typeof MemberAction>;

/** AI 起草的内容。时间、地点这类事实只能来自主办方，所以这里没有 */
export const EventSuggestion = z.object({
  title: text(40),
  subtitle: text(60),
  keywords: z.array(line(10)).max(4),
  description: text(2000),
  audience: text(200),
  kind: EventKind,
});
export type EventSuggestion = z.infer<typeof EventSuggestion>;

/** 发布前缺少的必填项（中文名称），全部填好时返回空数组 */
export function missingForPublish(info: EventInfo): string[] {
  const missing: string[] = [];
  if (!info.title) missing.push("名称");
  if (!info.description) missing.push("简介");
  if (!info.starts_at) missing.push("开始时间");
  if (!info.ends_at) missing.push("结束时间");
  if (!info.location) missing.push("地点");
  return missing;
}
