/** event 服务自己的表：活动和广场。改完跑 `pnpm db:generate event` 生成本服务的迁移。 */
import { sql } from "drizzle-orm";
import { defaultEventKind, originalWidgetId } from "@jiaoji/schema";
import {
  check,
  index,
  uniqueIndex,
  boolean,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  uuid,
  pgSchema,
} from "drizzle-orm/pg-core";
import type {
  ContentReportReason,
  ContentReportStatus,
  EventEdit,
  EventInfo,
  EventProfile,
  EventArtwork,
  EventSettingsEdit,
  EventTemplateId,
} from "@jiaoji/schema";

/** 本服务的 Postgres schema；数据库账号只能碰它和 shared */
export const eventSchema = pgSchema("event");

export const events = eventSchema.table(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    status: text("status").notNull().default("draft"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancellationReason: text("cancellation_reason"),
    changeRevision: integer("change_revision").notNull().default(0),
    templateId: text("template_id").$type<EventTemplateId>(),
    setupRequest: uuid("setup_request"),
    setupSourceId: uuid("setup_source_id"),
    setupPending: boolean("setup_pending").notNull().default(false),
    kind: text("kind").notNull().default(defaultEventKind),
    /** 服务端记录本场已删除的入口，防止过期表单重新接上旧内容。 */
    retiredWidgetIds: uuid("retired_widget_ids").array().notNull().default([]),
    /** 时间表沿用档案中的 phases，这里只记调度状态，旧活动默认为未启用。 */
    phaseRevision: integer("phase_revision").notNull().default(0),
    activePhase: text("active_phase"),
    manualPhase: text("manual_phase"),
    nextPhaseAt: timestamp("next_phase_at", { withTimezone: true }),
    /** 发布时生成；作废后换新码 */
    inviteCode: text("invite_code").unique(),
    joinPolicy: text("join_policy").notNull().default("open"),
    /** 参加者名单给谁看：organizer | members | public（见 @jiaoji/schema 的 PeopleVisibility） */
    peopleVisibility: text("people_visibility").notNull().default("members"),
    /** 主办方暂停了报名：已报名的不受影响，新的人暂时进不来 */
    registrationPaused: boolean("registration_paused").notNull().default(false),
    /** 报名截止时间；空表示不设 */
    joinDeadline: timestamp("join_deadline", { withTimezone: true }),
    /** 主办方的公告，显示在活动主页上 */
    announcement: text("announcement").notNull().default(""),
    announcementRevision: integer("announcement_revision").notNull().default(0),
    /** 仅结束时刻变更才换版。0 为未提醒，1–3 是已送入发件箱的最后一个窗口。 */
    retentionRevision: integer("retention_revision").notNull().default(1),
    reminderStage: integer("reminder_stage").notNull().default(0),
    /** 板块设置（广场、相册开不开，谁能发帖）。只存改过的项，读的时候补默认值 */
    settings: jsonb("settings")
      .$type<
        EventSettingsEdit & {
          poster_id?: string;
          artwork?: EventArtwork;
          admissions_closed?: boolean;
          announcement_public?: boolean;
          announcement_edit_revision?: number;
        }
      >()
      .notNull()
      .default({}),
    /** 活动主页和海报上展示的内容 */
    info: jsonb("info").$type<EventInfo>().notNull(),
    /** 面向人群：单独一列，公开读接口从不选它 */
    audience: text("audience").notNull().default(""),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("events_setup_request_idx").on(t.createdBy, t.setupRequest),
    uniqueIndex("events_resume_copy_idx")
      .on(t.createdBy, t.setupSourceId)
      .where(sql`${t.setupPending} AND ${t.setupRequest} IS NULL`),
    check("events_setup_draft", sql`NOT ${t.setupPending} OR ${t.status} = 'draft'`),
    check("events_reminder_stage_check", sql`${t.reminderStage} BETWEEN 0 AND 3`),
    index("events_phase_due_idx")
      .on(t.nextPhaseAt)
      .where(sql`${t.nextPhaseAt} is not null`),
    check("events_status_check", sql`${t.status} IN ('draft','published','cancelled')`),
    check("events_kind_check", sql`${t.kind} ~ '^[a-z][a-z0-9_]{1,31}$'`),
    check("events_join_policy_check", sql`${t.joinPolicy} IN ('open','approval','roster')`),
    check(
      "events_people_visibility_check",
      sql`${t.peopleVisibility} IN ('organizer','members','public')`,
    ),
  ],
);

/** 换码后旧链接不能指向别场。只留已用的码，不关联用户或活动。 */
export const issuedInviteCodes = eventSchema.table("issued_invite_codes", {
  code: text("code").primaryKey(),
});

/** 活动档案，按版本保存 */
export const eventProfiles = eventSchema.table(
  "event_profiles",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    profile: jsonb("profile").$type<EventProfile>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.version] })],
);

/**
 * 活动广场（决定 D50）：帖子、图片、评论、点赞。只有本场的成员和主办方读得到，不进推荐，也不给模型读。
 * 图片放在对象存储里，这里只存对象的 key；上传后先不挂帖子，发帖时再关联，没挂上的过一会儿清掉。
 */
export const eventPosts = eventSchema.table(
  "event_posts",
  {
    instanceId: uuid("instance_id").notNull().default(originalWidgetId("plaza")),
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").notNull(),
    /** 写入前已拒绝联系方式 */
    body: text("body").notNull().default(""),
    /** post | announcement（公告只有主办方能发） */
    kind: text("kind").notNull().default("post"),
    pinned: boolean("pinned").notNull().default(false),
    version: integer("version").notNull().default(1),
    hiddenAt: timestamp("hidden_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 作者改过正文或图片的时间 */
    editedAt: timestamp("edited_at", { withTimezone: true }),
  },
  (t) => [
    index("event_posts_event_idx").on(t.eventId, t.instanceId, t.pinned, t.createdAt),
    check("event_posts_version_check", sql`${t.version} > 0`),
    check("event_posts_kind_check", sql`${t.kind} IN ('post','announcement')`),
  ],
);

/** 不复制帖子或截图。删帖后仍可按事件和举报编号查结果。 */
export const eventPostReports = eventSchema.table(
  "event_post_reports",
  {
    instanceId: uuid("instance_id").notNull().default(originalWidgetId("plaza")),
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    targetId: uuid("target_id").notNull(),
    reporterId: uuid("reporter_id").notNull(),
    requestId: uuid("request_id").notNull(),
    reason: text("reason").$type<ContentReportReason>().notNull(),
    status: text("status").$type<ContentReportStatus>().notNull().default("pending"),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    decidedBy: uuid("decided_by"),
    decisionId: uuid("decision_id"),
  },
  (t) => [
    uniqueIndex("event_reports_submit").on(t.eventId, t.reporterId, t.requestId),
    uniqueIndex("event_reports_pending")
      .on(t.eventId, t.targetId, t.reporterId)
      .where(sql`${t.status} = 'pending'`),
    index("event_reports_queue").on(t.eventId, t.instanceId, t.createdAt, t.id),
    check("event_reports_reason", sql`${t.reason} in ('advertising','harassment','personal_data')`),
    check(
      "event_reports_resolution",
      sql`(
      ${t.status}='pending' and ${t.version}=1 and ${t.resolvedAt} is null
      and ${t.decidedBy} is null and ${t.decisionId} is null
    ) or (
      ${t.status} in ('hidden','kept') and ${t.version}=2 and ${t.resolvedAt} is not null
      and (${t.decidedBy} is null) = (${t.decisionId} is null)
    )`,
    ),
  ],
);

export const eventPostImages = eventSchema.table(
  "event_post_images",
  {
    instanceId: uuid("instance_id").notNull().default(originalWidgetId("plaza")),
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    uploaderId: uuid("uploader_id").notNull(),
    /** 发帖前为空 */
    postId: uuid("post_id").references(() => eventPosts.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    contentType: text("content_type").notNull(),
    /** 对象存储里的 key，如 event-plaza/{活动}/{图片}.jpg */
    storageKey: text("storage_key").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("event_post_images_post_idx").on(t.postId),
    index("event_post_images_event_idx").on(t.eventId, t.instanceId, t.createdAt),
  ],
);

export const eventPostComments = eventSchema.table(
  "event_post_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => eventPosts.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("event_post_comments_post_idx").on(t.postId, t.createdAt)],
);

export const eventPostLikes = eventSchema.table(
  "event_post_likes",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => eventPosts.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.userId] })],
);

/** 办活动对话里等主办方确认的修改。按对话存，对话本身归 agent，这里只记编号。 */
export const eventChatEdits = eventSchema.table("event_chat_edits", {
  conversationId: uuid("conversation_id").primaryKey(),
  eventId: uuid("event_id").notNull(),
  userId: uuid("user_id").notNull(),
  state: jsonb("state")
    .$type<{ pending?: { id: string; edit: EventEdit; base: EventEdit } | null }>()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
