/** 画像：事实 + 版式 + 发布（08 第 2.2 节）。21 在此基础上增量修改（builder_sessions、RLS 等）。 */
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { audienceEnum } from "./_types";
import { users } from "./identity";

export const facts = pgTable(
  "facts",
  {
    /** 短 ID，例如 f_7Kx2mP9q（D9），在推荐理由和画布中引用 */
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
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
export const factRevisions = pgTable(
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
export const layouts = pgTable(
  "layouts",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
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
export const publications = pgTable(
  "publications",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    scope: text("scope").notNull(),
    pubNo: integer("pub_no").notNull(),
    layoutRev: integer("layout_rev").notNull(),
    /** {"f_7Kx2mP9q": 3, ...} */
    factRevs: jsonb("fact_revs").notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.scope, t.pubNo] })],
);

/** 当前草稿和已发布版本的指针 */
export const profileHeads = pgTable(
  "profile_heads",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    scope: text("scope").notNull(),
    draftLayoutRev: integer("draft_layout_rev"),
    publishedPubNo: integer("published_pub_no"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.scope] })],
);
