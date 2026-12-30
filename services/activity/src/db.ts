/** activity 服务自己的表。改完跑 `pnpm db:generate activity` 生成本服务的迁移。 */
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { originalWidgetId } from "@jiaoji/schema";
import type {
  ContentReportReason,
  ContentReportStatus,
  FeedbackOpinion,
  FeedbackTopic,
} from "@jiaoji/schema";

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

/** 仅用于本人修改和按人去重。到期或注销时整行删除，不保留姓名、文字或提交时刻。 */
export const activityFeedback = activitySchema.table(
  "activity_feedback",
  {
    instanceId: uuid("instance_id").notNull().default(originalWidgetId("feedback")),
    eventId: uuid("event_id").notNull(),
    userId: uuid("user_id").notNull(),
    admissionId: uuid("admission_id").notNull(),
    version: integer("version").notNull(),
    opinion: text("opinion").$type<FeedbackOpinion>(),
    topic: text("topic").$type<FeedbackTopic>(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.userId, t.instanceId] }),
    index("feedback_user_idx").on(t.userId),
    check("feedback_version", sql`${t.version} > 0`),
    check("feedback_opinion", sql`${t.opinion} IN ('again','okay','improve')`),
    check("feedback_topic", sql`${t.topic} IN ('process','venue','people')`),
  ],
);

/** 只保留本场六个独立档位的数量。无答卷编号，不能还原某人选了哪一对。 */
export const feedbackTotals = activitySchema.table(
  "feedback_totals",
  {
    eventId: uuid("event_id").notNull(),
    instanceId: uuid("instance_id").notNull().default(originalWidgetId("feedback")),
    again: integer("again").notNull().default(0),
    okay: integer("okay").notNull().default(0),
    improve: integer("improve").notNull().default(0),
    process: integer("process").notNull().default(0),
    venue: integer("venue").notNull().default(0),
    people: integer("people").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.instanceId] }),
    check(
      "feedback_nonnegative",
      sql`least(${t.again},${t.okay},${t.improve},${t.process},${t.venue},${t.people})>=0`,
    ),
  ],
);

/** 同场同类的所有实例共用。关闭、移除或重新添加板块都不能重置已经预留的费用。 */
export const draftBudgets = activitySchema.table(
  "draft_budgets",
  {
    eventId: uuid("event_id").notNull(),
    kind: text("kind").notNull(),
    reservedFen: integer("reserved_fen").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.kind] }),
    check("nonnegative_draft_budget", sql`${t.reservedFen} >= 0`),
  ],
);
