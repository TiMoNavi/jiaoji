/** 活动（11 第 9 节）。任务 30。 */
import type { EventInfo, EventProfile } from "@jiaoji/schema";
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
