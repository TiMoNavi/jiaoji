/**
 * 活动信息与活动接口的数据结构。见 docs/design/11-event-creation.md。
 *
 * 公开结构（PublicEvent）里**没有面向人群**：它只给画像 AI 和推荐 AI 使用，
 * 经 EventRead.context 读取。
 */
import { z } from "zod";
import { CompetitionEntry, EventEntrances } from "./extension-contracts";
import { EventTemplateId } from "./phase-guide";
import { EventKind, IsoDateTime, Uuid } from "./common";

export const EVENT_STATUSES = ["draft", "published", "cancelled"] as const;
export const EventStatus = z.enum(EVENT_STATUSES);
export type EventStatus = z.infer<typeof EventStatus>;

/** open：凭邀请码直接加入；approval：主办方审批；roster：仅限名单 */
export const JOIN_POLICIES = ["open", "approval", "roster"] as const;
export const JoinPolicy = z.enum(JOIN_POLICIES);
export type JoinPolicy = z.infer<typeof JoinPolicy>;

export const joinOptions: Record<JoinPolicy, { label: string; hint: string; button: string }> = {
  open: { label: "谁都能来", hint: "报名就算成功", button: "报名" },
  approval: { label: "我来审核", hint: "你通过后才能参加", button: "申请参加" },
  roster: { label: "只限名单", hint: "名单上的人核对后报名", button: "核对名单并报名" },
};
export const EventCancellation = z.object({ at: IsoDateTime, reason: z.string().trim().max(200) });
export type EventCancellation = z.infer<typeof EventCancellation>;
export const CancelEvent = z.strictObject({
  confirm: z.literal(true),
  reason: EventCancellation.shape.reason.optional(),
});

/**
 * 参加者名单给谁看（主办方在管理页设置，AI 工具不能改）：
 * organizer 只有主办方；members 已入场的成员（默认）；public 拿到链接的所有人。
 * 场外读者还需本人在本版发布时同意公开。名单里只有昵称、主页地址和身份，没有联系方式。
 */
export const PEOPLE_VISIBILITIES = ["organizer", "members", "public"] as const;
export const PeopleVisibility = z.enum(PEOPLE_VISIBILITIES);
export type PeopleVisibility = z.infer<typeof PeopleVisibility>;

/**
 * 本场的入口和旧版广场、相册设置。主办方在管理页设置，AI 工具不能改。
 * - plaza：广场。posting 决定谁能发帖：members 本场所有成员；organizer 只有主办方（成员仍可评论、点赞）。
 * - album：相册（汇集广场里的图片）。
 */
export const POSTING_RULES = ["members", "organizer"] as const;
export const PostingRule = z.enum(POSTING_RULES);
export type PostingRule = z.infer<typeof PostingRule>;

/** 第一次发布时保存当时的场景和天空色。旧海报没有这项，继续沿用原设计。 */
const skyColor = z.string().regex(/^#[0-9a-f]{6}$/i);
export const EventArtwork = z.strictObject({
  scene: z.string().regex(/^scene-[a-z0-9][a-z0-9_-]{0,39}$/),
  colors: z.tuple([skyColor, skyColor, skyColor]),
});
export type EventArtwork = z.infer<typeof EventArtwork>;

export const EventSettings = z.object({
  artwork: EventArtwork.optional(),
  /** 只由海报上传接口生成，普通 settings 编辑不能指定图片 */
  poster_id: Uuid.optional(),
  entrances: EventEntrances.optional(),
  plaza: z.object({ enabled: z.boolean(), posting: PostingRule }),
  album: z.object({ enabled: z.boolean() }),
});
export type EventSettings = z.infer<typeof EventSettings>;

export const DEFAULT_EVENT_SETTINGS: EventSettings = {
  plaza: { enabled: true, posting: "members" },
  album: { enabled: true },
};

/** 主办方开始改入口时看到的开关、来源和顺序。海报可独立更新。 */
export const EntranceBaseline = EventSettings.omit({ poster_id: true, artwork: true });
export type EntranceBaseline = z.infer<typeof EntranceBaseline>;

/** 修改板块设置时只写要改的项 */
export const EventSettingsEdit = z
  .object({
    entrances: EventEntrances,
    baseline: EntranceBaseline,
    plaza: z.object({ enabled: z.boolean(), posting: PostingRule }).partial(),
    album: z.object({ enabled: z.boolean() }).partial(),
  })
  .partial();
export type EventSettingsEdit = z.infer<typeof EventSettingsEdit>;

/** 把库里存的（可能缺项的）设置补成完整的，新增板块不用改旧数据 */
export function resolveEventSettings(
  stored: (EventSettingsEdit & { poster_id?: string; artwork?: EventArtwork }) | null | undefined,
): EventSettings {
  return {
    ...(stored?.artwork ? { artwork: stored.artwork } : {}),
    ...(stored?.poster_id ? { poster_id: stored.poster_id } : {}),
    ...(stored?.entrances ? { entrances: stored.entrances } : {}),
    plaza: { ...DEFAULT_EVENT_SETTINGS.plaza, ...stored?.plaza },
    album: { ...DEFAULT_EVENT_SETTINGS.album, ...stored?.album },
  };
}

/** 现在能不能报名：open 可以；paused 主办方暂停了；closed 已过报名截止时间或活动已结束 */
export const REGISTRATION_STATES = ["open", "paused", "closed"] as const;
export const RegistrationState = z.enum(REGISTRATION_STATES);
export type RegistrationState = z.infer<typeof RegistrationState>;

export const EVENT_ROLES = ["organizer", "member"] as const;
export const EventRole = z.enum(EVENT_ROLES);
export type EventRole = z.infer<typeof EventRole>;

/**
 * 身份之外的职责，一个人可以有多个（18 第 4 节）。创建者的身份是 organizer，其余人是 member。
 * - admin 管理员：和创建者一样管理活动，但不能删除、结束活动，也不能任免管理员；
 * - staff 工作人员：现场补签、确认打卡任务；
 * - judge 评委、guest 嘉宾：名单上的标记，评哪个比赛仍在比赛板块里指定。
 */
export const EVENT_DUTIES = ["admin", "staff", "judge", "guest"] as const;
export const EventDuty = z.enum(EVENT_DUTIES);
export type EventDuty = z.infer<typeof EventDuty>;
export const EventDuties = z.object({ duties: z.array(EventDuty).max(EVENT_DUTIES.length) });

export const MEMBER_STATES = ["active", "pending", "waitlisted", "left", "removed"] as const;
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
  untimed: z.boolean().optional(),
  /** 时间待定属于报名前期，不能按手动推进的活动开放现场。 */
  time_pending: z.boolean().optional(),
  waitlist_enabled: z.boolean().optional(),
  competition_entry: CompetitionEntry.optional(),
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

export function waitlistEnabled(info: { capacity: number | null; waitlist_enabled?: boolean }) {
  return info.capacity !== null && info.waitlist_enabled !== false;
}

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
  people_visibility: PeopleVisibility,
  /** 暂停报名：已报名的不受影响，新的人暂时进不来 */
  registration_paused: z.boolean(),
  /** 报名截止时间，空表示不设 */
  join_deadline: IsoDateTime.nullable(),
  /** 主办方的公告，显示在活动主页上 */
  announcement: text(500),
  /** 同步到邀请页需由主办方选择。 */
  announcement_public: z.boolean(),
  /** 保存时用来核对上次看到的版本，不能由页面指定下一版。 */
  announcement_revision: z.int().nonnegative(),
  /** 板块设置：广场、相册开不开，谁能发帖 */
  settings: EventSettingsEdit,
}).partial();
export type EventEdit = z.infer<typeof EventEdit>;

/** 模板只在创建时套用。重试同一操作须带回原编号。 */
export const EventCreate = EventEdit.extend({
  template_id: EventTemplateId.optional(),
  request_id: Uuid.optional(),
}).refine(
  (input) => !!input.template_id === !!input.request_id,
  "从模板创建时需同时提供模板和操作编号",
);
export type EventCreate = z.infer<typeof EventCreate>;

/** 主办方看到的活动 */
export const OwnedEvent = z.object({
  /** 仅对话预览返回，尚未应用到公开活动 */
  pending: z.object({ id: Uuid, edit: EventEdit }).optional(),
  id: Uuid,
  status: EventStatus,
  code: InviteCode.nullable(),
  kind: EventKind,
  audience: z.string(),
  join_policy: JoinPolicy,
  people_visibility: PeopleVisibility,
  registration_paused: z.boolean(),
  join_deadline: IsoDateTime.nullable(),
  announcement: z.string(),
  settings: EventSettings,
  info: EventInfo,
  member_count: z.int().nonnegative(),
  pending_count: z.int().nonnegative(),
  waitlisted_count: z.int().nonnegative().optional(),
  announcement_public: z.boolean().optional(),
  announcement_revision: z.int().nonnegative().optional(),
  /** 站内公告的收件人数，不含本次发送者。 */
  announcement_recipient_count: z.int().nonnegative().optional(),
  cancellation: EventCancellation.optional(),
  template_id: EventTemplateId.nullish(),
  /** 看这页的人是不是创建者：删除、结束、复制和任免管理员只有创建者能做 */
  is_owner: z.boolean(),
});
export type OwnedEvent = z.infer<typeof OwnedEvent>;

/** 邀请链接不给出未开放入口的题目、实例编号和管理排序。 */
export const PublicEventSettings = EventSettings.pick({
  artwork: true,
  poster_id: true,
  plaza: true,
  album: true,
});

/** 凭邀请码能看到的活动。viewer 是当前访问者与这场活动的关系，未登录为 null */
export const PublicEvent = z.object({
  status: EventStatus.optional(),
  cancellation: EventCancellation.optional(),
  code: InviteCode,
  join_policy: JoinPolicy,
  people_visibility: PeopleVisibility,
  announcement: z.string(),
  settings: PublicEventSettings,
  registration: RegistrationState,
  join_deadline: IsoDateTime.nullable(),
  info: EventInfo,
  full: z.boolean(),
  viewer: z
    .object({
      role: EventRole.nullable(),
      duties: z.array(EventDuty),
      state: MemberState.nullable(),
      /** 主办方和已入场的成员能拿到：主办方用它进管理页，成员用它进广场。能不能读写由服务端按成员身份判断 */
      event_id: Uuid.nullable(),
    })
    .nullable(),
});
export type PublicEvent = z.infer<typeof PublicEvent>;

/** “我的活动”列表中的一项 */
export const EventSummary = z.object({
  artwork: EventArtwork.optional(),
  poster_id: Uuid.optional(),
  time_pending: z.boolean().optional(),
  untimed: z.boolean().optional(),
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

/** 延迟生效的审核操作，仅管理端可见。 */
export const AdmissionDecision = z.strictObject({
  id: Uuid,
  action: z.enum(["approve", "reject", "remove"]),
  by: Uuid,
  due: IsoDateTime,
});
export type AdmissionDecision = z.infer<typeof AdmissionDecision>;

export const EventMember = z.object({
  pending_decision: AdmissionDecision.nullish(),
  waitlisted_at: IsoDateTime.nullish(),
  user_id: Uuid,
  display_name: z.string(),
  has_profile: z.boolean(),
  role: EventRole,
  duties: z.array(EventDuty),
  state: MemberState,
  joined_at: IsoDateTime.nullable(),
});
export type EventMember = z.infer<typeof EventMember>;

/** 活动主页上的一位参加者。只有公开字段，不含联系方式 */
export const EventPerson = z.object({
  /** 画像主页地址 /p/{handle}；还没有 handle 时为 null */
  handle: z.string().nullable(),
  display_name: z.string(),
  has_profile: z.boolean(),
  role: EventRole,
  joined_at: IsoDateTime.nullable(),
});
export type EventPerson = z.infer<typeof EventPerson>;

/** GET /invites/{code}/people。visible 为 false 时 items 为空；total 是已入场成员数，不含主办方（与 member_count 一致） */
export const EventPeople = z.object({
  visibility: PeopleVisibility,
  visible: z.boolean(),
  total: z.int().nonnegative(),
  items: z.array(EventPerson),
});
export type EventPeople = z.infer<typeof EventPeople>;

/** allow_reapply 只解除移出限制，不能代替本人重新报名或名单核验。 */
export const MemberAction = z.enum(["approve", "reject", "remove", "allow_reapply"]);
export type MemberAction = z.infer<typeof MemberAction>;

/** 只采纳主办方明确给的内容，含糊的时间保留空白交给本人。 */
export const EventAutofill = EventInfo.pick({
  title: true,
  starts_at: true,
  ends_at: true,
  location: true,
  capacity: true,
  description: true,
})
  .partial()
  .extend({
    template_id: EventTemplateId.optional(),
    join_policy: JoinPolicy.optional(),
    /** 只说了哪天、没说几点时用它。时刻由本人补。 */
    day: z.iso.date().optional(),
    /** 按“下午”“50 人左右”这类大概说法填的项，页面提醒可以改。 */
    rough: z
      .array(z.enum(["time", "capacity"]))
      .max(2)
      .optional(),
  });
export type EventAutofill = z.infer<typeof EventAutofill>;
export const EventRecap = z.strictObject({ text: line(500), source: z.enum(["ai", "template"]) });
export type EventRecap = z.infer<typeof EventRecap>;

/** 已有的 AI 起草接口保留原稿，三屏表单只采用 fill 中可核对的值。 */
export const EventSuggestion = z.object({
  fill: EventAutofill.optional(),
  title: text(40),
  subtitle: text(60),
  keywords: z.array(line(10)).max(4),
  description: text(2000),
  audience: text(200),
  kind: EventKind,
});
export type EventSuggestion = z.infer<typeof EventSuggestion>;

export function pendingTimeConflict(
  info: Pick<EventInfo, "starts_at" | "ends_at" | "untimed" | "time_pending">,
) {
  return Boolean(info.time_pending && (info.untimed || info.starts_at || info.ends_at));
}

/** 发布前缺少的必填项（中文名称），全部填好时返回空数组 */
export function missingForPublish(info: EventInfo): string[] {
  const missing: string[] = [];
  if (!info.title) missing.push("名称");
  if (pendingTimeConflict(info)) missing.push("时间设置");
  else if ((!info.untimed && !info.time_pending) || info.starts_at || info.ends_at) {
    if (!info.starts_at) missing.push("开始时间");
    if (!info.ends_at) missing.push("结束时间");
  }
  if (!info.location) missing.push("地点");
  return missing;
}

/** 海报在对象存储里的位置。分享服务写入和读取，活动服务删草稿时清掉 */
export const posterKey = (eventId: string, posterId: string) => `posters/${eventId}/${posterId}`;
