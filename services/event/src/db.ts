/** event 服务自己的表：活动、成员和广场。改完跑 `pnpm db:generate event` 生成本服务的迁移。 */
import { sql } from "drizzle-orm";
import {
  check,
  index,
  boolean,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  pgSchema,
} from "drizzle-orm/pg-core";
import type { EventEdit, EventInfo, EventProfile, EventSettingsEdit } from "@jiaoji/schema";

/** 本服务的 Postgres schema；数据库账号只能碰它和 shared */
export const eventSchema = pgSchema("event");

export const events = eventSchema.table(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    status: text("status").notNull().default("draft"),
    kind: text("kind").notNull().default("custom"),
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
    /** 板块设置（广场、相册开不开，谁能发帖）。只存改过的项，读的时候补默认值 */
    settings: jsonb("settings")
      .$type<EventSettingsEdit & { poster_id?: string }>()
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
    check("events_status_check", sql`${t.status} IN ('draft','published')`),
    check(
      "events_kind_check",
      sql`${t.kind} IN ('hackathon','academic','casual','forum','custom')`,
    ),
    check("events_join_policy_check", sql`${t.joinPolicy} IN ('open','approval')`),
    check(
      "events_people_visibility_check",
      sql`${t.peopleVisibility} IN ('organizer','members','public')`,
    ),
  ],
);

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

export const eventMembers = eventSchema.table(
  "event_members",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    role: text("role").notNull().default("member"),
    /** 身份之外的职责（admin、staff、judge、guest）；离开活动时清空 */
    duties: text("duties")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    state: text("state").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.userId] }),
    index("event_members_user_idx").on(t.userId),
    check("event_members_role_check", sql`${t.role} IN ('organizer','member')`),
    check("event_members_state_check", sql`${t.state} IN ('active','pending','left','removed')`),
  ],
);

/**
 * 活动广场（决定 D50）：帖子、图片、评论、点赞。只有本场的成员和主办方读得到，不进推荐，也不给模型读。
 * 图片放在对象存储里，这里只存对象的 key；上传后先不挂帖子，发帖时再关联，没挂上的过一会儿清掉。
 */
export const eventPosts = eventSchema.table(
  "event_posts",
  {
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
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 作者改过正文或图片的时间 */
    editedAt: timestamp("edited_at", { withTimezone: true }),
  },
  (t) => [
    index("event_posts_event_idx").on(t.eventId, t.pinned, t.createdAt),
    check("event_posts_kind_check", sql`${t.kind} IN ('post','announcement')`),
  ],
);

export const eventPostImages = eventSchema.table(
  "event_post_images",
  {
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
    index("event_post_images_event_idx").on(t.eventId, t.createdAt),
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

/** 活动里开启的功能模块实例（16 第 8 节）。配置归主办方，state 由模块自己维护 */
export const activities = eventSchema.table(
  "activities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    kindVersion: integer("kind_version").notNull(),
    title: text("title").notNull(),
    config: jsonb("config").$type<unknown>().notNull(),
    /** 接入的上游：名字到另一个实例的 id */
    links: jsonb("links").$type<Record<string, string>>().notNull().default({}),
    state: jsonb("state").$type<unknown>().notNull(),
    open: boolean("open").notNull().default(true),
    version: integer("version").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("activities_event_idx").on(t.eventId, t.createdAt)],
);

/** 只追加的动作记录；(实例, 人, 请求号) 唯一，重发不会执行两次 */
export const activityActions = eventSchema.table(
  "activity_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").notNull(),
    action: text("action").notNull(),
    input: jsonb("input").$type<Record<string, unknown>>().notNull(),
    requestId: uuid("request_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("activity_actions_request").on(t.activityId, t.actorId, t.requestId)],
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
