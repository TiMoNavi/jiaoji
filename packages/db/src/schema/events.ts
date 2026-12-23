/** 活动（11 第 9 节）。任务 30。 */
import type { EventEdit, EventInfo, EventProfile, EventSettingsEdit } from "@jiaoji/schema";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  boolean,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./identity";

export const events = pgTable(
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
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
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
export const eventProfiles = pgTable(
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

export const eventMembers = pgTable(
  "event_members",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("member"),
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
export const eventPosts = pgTable(
  "event_posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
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

export const eventPostImages = pgTable(
  "event_post_images",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    uploaderId: uuid("uploader_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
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

export const eventPostComments = pgTable(
  "event_post_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => eventPosts.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("event_post_comments_post_idx").on(t.postId, t.createdAt)],
);

export const eventPostLikes = pgTable(
  "event_post_likes",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => eventPosts.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.userId] })],
);

/** 办活动对话里等主办方确认的修改。按对话存，对话本身归 agent，这里只记编号。 */
export const eventChatEdits = pgTable("event_chat_edits", {
  conversationId: uuid("conversation_id").primaryKey(),
  eventId: uuid("event_id").notNull(),
  userId: uuid("user_id").notNull(),
  state: jsonb("state")
    .$type<{ pending?: { id: string; edit: EventEdit; base: EventEdit } | null }>()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
