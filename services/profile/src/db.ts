/** profile 服务自己的表：画像事实、版式和发布。profile_snapshots 是 2026-12-22 起不再读写的旧发布数据，表和数据先保留。改完跑 `pnpm db:generate profile` 生成本服务的迁移。 */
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
  uuid,
  pgSchema,
} from "drizzle-orm/pg-core";
import { audienceEnum } from "@jiaoji/db/shared";

/** 本服务的 Postgres schema；数据库账号只能碰它和 shared */
export const profileSchema = pgSchema("profile");

export const facts = profileSchema.table(
  "facts",
  {
    /** 短 ID，例如 f_7Kx2mP9q（D9），在推荐理由和画布中引用 */
    id: text("id").primaryKey(),
    userId: uuid("user_id").notNull(),
    /** identity | now | offer | seek | evidence | interest | style | link | none */
    role: text("role").notNull(),
    /** 归属的积木类型 */
    blockType: text("block_type").notNull(),
    text: text("text").notNull(),
    data: jsonb("data").notNull().default({}),
    audience: audienceEnum("audience").notNull().default("public"),
    aiUse: text("ai_use")
      .array()
      .notNull()
      .default(sql`'{build,match_rank,match_cite}'::text[]`),
    /** 非空 = 只属于这场活动 */
    eventId: uuid("event_id"),
    /** interview | file | link | photo | assessment | user_edit */
    sourceKind: text("source_kind").notNull(),
    sourceRef: jsonb("source_ref"),
    status: text("status").notNull().default("draft"),
    rev: integer("rev").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("facts_owner").on(t.userId, t.status),
    index("facts_event")
      .on(t.eventId)
      .where(sql`${t.eventId} IS NOT NULL`),
    check("facts_id_format", sql`${t.id} ~ '^f_[2-9A-HJ-NP-Za-km-np-z]{8}$'`),
    check("facts_text_length", sql`char_length(${t.text}) BETWEEN 1 AND 500`),
    check("facts_status_check", sql`${t.status} IN ('draft','confirmed','withdrawn')`),
    check(
      "facts_ai_use_check",
      sql`${t.aiUse} <@ ARRAY['build','match_rank','match_cite']::text[]`,
    ),
    check(
      "facts_source_kind_check",
      sql`${t.sourceKind} IN ('interview','file','link','photo','assessment','user_edit')`,
    ),
  ],
);

/** 每次修改都留痕：谁改的、改成什么 */
export const factRevisions = profileSchema.table(
  "fact_revisions",
  {
    factId: text("fact_id")
      .notNull()
      .references(() => facts.id),
    rev: integer("rev").notNull(),
    text: text("text"),
    data: jsonb("data"),
    audience: audienceEnum("audience"),
    aiUse: text("ai_use").array(),
    /** user | ai:<run_id> */
    actor: text("actor").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.factId, t.rev] })],
);

/** 版式：积木树，只引用事实 ID */
export const layouts = profileSchema.table(
  "layouts",
  {
    userId: uuid("user_id").notNull(),
    /** 'global' | 'event:<id>'（活动覆盖层） */
    scope: text("scope").notNull(),
    rev: integer("rev").notNull(),
    /** manual | card | bento | academic … */
    template: text("template").notNull(),
    theme: jsonb("theme").notNull(),
    /** LayoutNode[]（@jiaoji/schema） */
    tree: jsonb("tree").notNull(),
    actor: text("actor").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.scope, t.rev] })],
);

/** 发布 = 冻结一组事实修订号 + 一个版式修订号 */
export const publications = profileSchema.table(
  "publications",
  {
    userId: uuid("user_id").notNull(),
    scope: text("scope").notNull(),
    pubNo: integer("pub_no").notNull(),
    layoutRev: integer("layout_rev").notNull(),
    /** {"f_7Kx2mP9q": 3, ...} */
    factRevs: jsonb("fact_revs").notNull(),
    /** 发布时独立保存的页面数据，旧版本按修订号还原。 */
    pageData: jsonb("page_data"),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.scope, t.pubNo] })],
);

/** 当前草稿和已发布版本的指针 */
export const profileHeads = profileSchema.table(
  "profile_heads",
  {
    userId: uuid("user_id").notNull(),
    scope: text("scope").notNull(),
    draftLayoutRev: integer("draft_layout_rev"),
    publishedPubNo: integer("published_pub_no"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.scope] })],
);

/**
 * 画像访谈的会话状态（21）：当前阶段、发过的卡片（点选时据此写入）、联系方式面板有没有打开过。
 * 一个人一行；草稿本身在 facts 和 layouts 里。
 */
export const builderSessions = profileSchema.table("builder_sessions", {
  userId: uuid("user_id").primaryKey(),
  /** 正在为哪场活动做画像（决定镜头）；空 = 通用画像 */
  eventId: uuid("event_id"),
  /** opening | experience | purpose | extras | review */
  stage: text("stage").notNull().default("opening"),
  /** 发给本人的卡片：ask（带 writes 的选项）、confirm、preview。点选和确认都对照这里 */
  cards: jsonb("cards")
    .notNull()
    .default(sql`'[]'::jsonb`),
  contactOpened: boolean("contact_opened").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** 用户完成进场资料填写后的权威副本，供登录分流和画像对话复用。 */
export const onboardingProfiles = profileSchema.table("onboarding_profiles", {
  userId: uuid("user_id").primaryKey(),
  data: jsonb("data")
    .$type<{
      name: string;
      role: string;
      skills: string[];
      interests: string[];
      material: string;
    }>()
    .notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const profileSnapshots = profileSchema.table("profile_snapshots", {
  userId: uuid("user_id").primaryKey(),
  /** 渲染画像用的数据，写入前已把联系方式换成占位符 */
  data: jsonb("data").$type<Record<string, unknown>>().notNull(),
  version: integer("version").notNull().default(1),
  publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
});
