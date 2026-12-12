/** 活动（11 第 9 节）。任务 30。 */
import type { EventInfo, EventProfile } from "@jiaoji/schema";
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
