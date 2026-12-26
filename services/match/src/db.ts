/** 本服务只在自己的表保存本场需要。联系方式、画像和成员名单均由各自的服务负责。 */
import type { NeedVisibility, ResourceKind } from "@jiaoji/schema";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgSchema,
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
