/** 本服务保存本场需要与个人反馈。联系方式、画像和成员名单均由各自的服务负责。 */
import type {
  MeetingAnswer,
  NeedVisibility,
  ReportSection,
  ResourceKind,
  ShareIntention,
} from "@jiaoji/schema";
import { sql } from "drizzle-orm";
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
  uuid,
} from "drizzle-orm/pg-core";

export const matchSchema = pgSchema("match");

export const needs = matchSchema.table(
  "needs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id").notNull(),
    userId: uuid("user_id").notNull(),
    admissionId: uuid("admission_id").notNull(),
    requestId: uuid("request_id").notNull(),
    version: integer("version").notNull().default(1),
    text: text("text").notNull(),
    visibility: text("visibility").$type<NeedVisibility>().notNull(),
    category: text("category").$type<ResourceKind>(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    stoppedAt: timestamp("stopped_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("needs_request").on(t.eventId, t.userId, t.admissionId, t.requestId),
    index("needs_user").on(t.userId),
    check("needs_visibility", sql`${t.visibility} in ('members','recommendation_only')`),
    check("needs_version", sql`${t.version} > 0`),
    check("needs_text", sql`length(trim(${t.text})) between 1 and 300`),
  ],
);

/** 满 30 天后只留整个活动有几条需要，不保留分类、成员、可见范围或正文。 */
export const needTotals = matchSchema.table("need_totals", {
  eventId: uuid("event_id").primaryKey(),
  total: integer("total").notNull(),
});

export type NeedRow = typeof needs.$inferSelect;

/** 每人每次介绍一份。来源仅留是否来自推荐，不保存另一方、推荐编号或联系方式。 */
export const meetingFeedback = matchSchema.table(
  "meeting_feedback",
  {
    eventId: uuid("event_id").notNull(),
    userId: uuid("user_id").notNull(),
    admissionId: uuid("admission_id").notNull(),
    grantId: uuid("grant_id").notNull(),
    recommended: boolean("recommended").notNull(),
    answer: text("answer").$type<MeetingAnswer>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.userId, t.grantId] }),
    index("meeting_feedback_user").on(t.userId),
    check(
      "meeting_feedback_answer",
      sql`${t.answer} in ('unknown','not_met','not_helpful','helpful')`,
    ),
  ],
);

/** 分享意愿与实际成功的三种操作互不推断，无收件人与操作时间线。 */
export const sharingFeedback = matchSchema.table(
  "sharing_feedback",
  {
    eventId: uuid("event_id").notNull(),
    userId: uuid("user_id").notNull(),
    admissionId: uuid("admission_id").notNull(),
    willingness: text("willingness")
      .$type<ShareIntention["willingness"]>()
      .notNull()
      .default("unknown"),
    saved: boolean("saved").notNull().default(false),
    copied: boolean("copied").notNull().default(false),
    shared: boolean("shared").notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.userId, t.admissionId] }),
    index("sharing_feedback_user").on(t.userId),
    check("sharing_feedback_willingness", sql`${t.willingness} in ('unknown','yes','no')`),
  ],
);

/** 到期只保留已做小样本保护的统计，不能重新按人或配对查询。 */
export const feedbackTotals = matchSchema.table("feedback_totals", {
  eventId: uuid("event_id").primaryKey(),
  sections: jsonb("sections").$type<ReportSection[]>().notNull(),
});
