/** activity 服务自己的表。改完跑 `pnpm db:generate activity` 生成本服务的迁移。 */
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { ContentReportReason, ContentReportStatus } from "@jiaoji/schema";

/** 本服务的 Postgres schema；数据库账号只能碰它和 shared */
export const activitySchema = pgSchema("activity");

/** 活动里开启的功能模块实例（16 第 8 节）。配置归主办方，state 由模块自己维护 */
export const activities = activitySchema.table(
  "activities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** 活动归 event 服务，这里只记编号 */
    eventId: uuid("event_id").notNull(),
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
export const activityActions = activitySchema.table(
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

/** 不复制被举报的内容。撤下直接改变板块状态，不依赖举报人是否保留账号。 */
export const contentReports = activitySchema.table(
  "content_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id").notNull(),
    activityId: uuid("activity_id").notNull(),
    targetId: uuid("target_id").notNull(),
    targetKind: text("target_kind").$type<"team" | "project">().notNull(),
    reason: text("reason").$type<ContentReportReason>().notNull(),
    reporterId: uuid("reporter_id").notNull(),
    requestId: uuid("request_id").notNull(),
    status: text("status").$type<ContentReportStatus>().notNull().default("pending"),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: uuid("resolved_by"),
    decisionId: uuid("decision_id"),
  },
  (t) => [
    unique("report_submission").on(t.eventId, t.reporterId, t.requestId),
    unique("report_resolution").on(t.eventId, t.resolvedBy, t.decisionId),
    uniqueIndex("one_outstanding_report")
      .on(t.eventId, t.activityId, t.targetId, t.reporterId)
      .where(sql`${t.status} = 'pending'`),
    index("reports_by_event").on(t.eventId, t.createdAt, t.id),
    index("reports_by_reporter").on(t.reporterId, t.eventId, t.createdAt, t.id),
    check("report_kind", sql`${t.targetKind} IN ('team','project')`),
    check(
      "report_status",
      sql`(${t.status} = 'pending' AND ${t.resolvedAt} IS NULL AND ${t.version} = 1) OR (${t.status} IN ('kept','hidden') AND ${t.resolvedAt} IS NOT NULL AND ${t.version} = 2)`,
    ),
  ],
);
