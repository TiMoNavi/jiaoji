/** signup 服务自己的表：谁在哪场活动里。改完跑 `pnpm db:generate signup` 生成本服务的迁移。 */
import { sql } from "drizzle-orm";
import type { AdmissionDecision } from "@jiaoji/schema";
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
  uuid,
} from "drizzle-orm/pg-core";

/** 本服务的 Postgres schema；数据库账号只能碰它和 shared */
export const signupSchema = pgSchema("signup");

export const eventMembers = signupSchema.table(
  "event_members",
  {
    /** 活动归 event 服务，这里只记编号 */
    eventId: uuid("event_id").notNull(),
    userId: uuid("user_id").notNull(),
    /** 仅用于内部核对本次入场。退出或移出后原来的比赛任命失效。 */
    admissionId: uuid("admission_id").notNull().defaultRandom(),
    decisionRevision: integer("decision_revision").notNull().default(0),
    /** 新申请不沿用上一轮的决定；旧场无法追溯时按原有入场时间判断。 */
    firstDecisionVersion: integer("first_decision_version"),
    role: text("role").notNull().default("member"),
    /** 身份之外的职责（admin、staff、judge、guest）；离开活动时清空 */
    duties: text("duties")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    state: text("state").notNull(),
    waitlistedAt: timestamp("waitlisted_at", { withTimezone: true }),
    pendingDecision: jsonb("pending_decision").$type<AdmissionDecision>(),
    /** 旧场可能未记入场时间，不能据空时间认定从未入场。 */
    hasJoined: boolean("has_joined").notNull().default(false),
    joinedAt: timestamp("joined_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.userId] }),
    index("event_members_user_idx").on(t.userId),
    index("event_members_queue_idx")
      .on(t.eventId, t.waitlistedAt, t.userId)
      .where(sql`${t.state} = 'waitlisted'`),
    index("event_members_decision_idx")
      .on(t.eventId)
      .where(sql`${t.pendingDecision} is not null`),
    check("event_members_role_check", sql`${t.role} IN ('organizer','member')`),
    check(
      "event_members_state_check",
      sql`${t.state} IN ('active','pending','waitlisted','left','removed')`,
    ),
  ],
);
