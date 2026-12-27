/** roster 服务自己的表。改完跑 `pnpm db:generate roster` 生成本服务的迁移。 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import type { RegistrationAnswer, RegistrationQuestion, RosterMethod } from "@jiaoji/schema";

/** 本服务的 Postgres schema；有学号等敏感信息，别的服务账号连不上。 */
export const rosterSchema = pgSchema("roster");

export const rosters = rosterSchema.table("rosters", {
  eventId: uuid("event_id").primaryKey(),
  methods: jsonb("methods").$type<string[]>().notNull(),
  createdBy: uuid("created_by").notNull(),
  /** 旧名单默认直通。仅名单与只填资料互斥，不能悄悄改变用途。 */
  admits: boolean("admits").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** 到期后仅保留本场匿名认领总数，不能外键关联即将清除的名单。 */
export const rosterTotals = rosterSchema.table(
  "roster_totals",
  {
    eventId: uuid("event_id").primaryKey(),
    total: integer("total").notNull(),
    claimed: integer("claimed").notNull(),
  },
  (table) => [
    check(
      "roster_totals_counts",
      sql`${table.total} > 0 AND ${table.claimed} BETWEEN 0 AND ${table.total}`,
    ),
  ],
);

export const entries = rosterSchema.table(
  "entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id").notNull(),
    /** 再次导入时认出同一个人：学号、手机、邮箱摘要依次取第一个，都没有用姓名加单位 */
    identityKey: text("identity_key").notNull(),
    studentId: text("student_id"),
    /** 仅管理端对账使用，不拼进个人资料或报名题预填。 */
    className: text("class_name"),
    /** 手机号、邮箱只存摘要，和账号服务的登录身份一致 */
    phoneDigest: text("phone_digest"),
    phoneTail: text("phone_tail"),
    emailDigest: text("email_digest"),
    codeDigest: text("code_digest"),
    linkDigest: text("link_digest"),
    duties: jsonb("duties").$type<string[]>().notNull().default([]),
    prefill: jsonb("prefill").$type<Record<string, unknown>>().notNull(),
    status: text("status")
      .$type<"unclaimed" | "awaiting" | "claimed">()
      .notNull()
      .default("unclaimed"),
    claimedBy: uuid("claimed_by"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("entries_identity_idx").on(t.eventId, t.identityKey),
    index("entries_claimed_idx").on(t.claimedBy),
  ],
);

/** 核验已通过、入场还在确认中。旧请求只能释放或确认自己持有的那一次。 */
export const claimReservations = rosterSchema.table(
  "claim_reservations",
  {
    entryId: uuid("entry_id")
      .primaryKey()
      .references(() => entries.id, { onDelete: "cascade" }),
    eventId: uuid("event_id").notNull(),
    userId: uuid("user_id").notNull(),
    attemptId: uuid("attempt_id").notNull().defaultRandom(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [uniqueIndex("claim_reservations_user_idx").on(table.eventId, table.userId)],
);

/** 仅凭学号只记录申请。未匹配的只记提交状态，不保存所填学号。 */
export const studentApplications = rosterSchema.table(
  "student_applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => rosters.eventId, { onDelete: "cascade" }),
    entryId: uuid("entry_id").references(() => entries.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("student_applications_entry_user_idx").on(table.entryId, table.userId),
    index("student_applications_event_user_idx").on(table.eventId, table.userId),
  ],
);

/** 报名服务完成写入前保留题版。并行提交用不同编号，不存人员或答案。 */
export const registrationChecks = rosterSchema.table(
  "registration_checks",
  {
    token: uuid("token").primaryKey(),
    eventId: uuid("event_id").notNull(),
    until: timestamp("until", { withTimezone: true }).notNull(),
  },
  (table) => [index("registration_checks_event_idx").on(table.eventId, table.until)],
);

// 每版独立追加。答案始终引用当时的题目和选项文字。
export const registrationForms = rosterSchema.table(
  "registration_forms",
  {
    eventId: uuid("event_id").notNull(),
    version: integer("version").notNull(),
    enabled: boolean("enabled").notNull(),
    questions: jsonb("questions").$type<RegistrationQuestion[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.version] }),
    check("registration_forms_version_check", sql`${table.version} > 0`),
  ],
);

export const registrationAnswers = rosterSchema.table(
  "registration_answers",
  {
    eventId: uuid("event_id").notNull(),
    userId: uuid("user_id").notNull(),
    version: integer("version").notNull(),
    answers: jsonb("answers").$type<RegistrationAnswer[]>().notNull(),
    // 每版一张有效答卷。草稿没有提交号，补正须核对原提交号，新提交号不能跨版本复用。
    submissionId: uuid("submission_id"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.userId, table.version] }),
    foreignKey({
      name: "registration_answers_form_fk",
      columns: [table.eventId, table.version],
      foreignColumns: [registrationForms.eventId, registrationForms.version],
    }),
    uniqueIndex("registration_answers_submission_idx").on(
      table.eventId,
      table.userId,
      table.submissionId,
    ),
    index("registration_answers_form_idx").on(table.eventId, table.version),
  ],
);

/** 已核验、待填表。只允许本人使用指定的预填，真正入场仍需再核验。 */
export const registrationClearances = rosterSchema.table(
  "registration_clearances",
  {
    entryId: uuid("entry_id")
      .primaryKey()
      .references(() => entries.id, { onDelete: "cascade" }),
    eventId: uuid("event_id").notNull(),
    userId: uuid("user_id").notNull(),
    method: text("method").$type<RosterMethod>().notNull(),
    // 人工核验必须指向这一次申请，拒绝或取消时预填权限同时失效。
    applicationId: uuid("application_id"),
  },
  (table) => [
    uniqueIndex("registration_clearances_user_idx").on(table.eventId, table.userId),
    foreignKey({
      name: "registration_clearances_application_fk",
      columns: [table.applicationId],
      foreignColumns: [studentApplications.id],
    }).onDelete("cascade"),
    check(
      "registration_clearances_manual_check",
      sql`(${table.method} = 'student') = (${table.applicationId} is not null)`,
    ),
  ],
);

/** 主办方看过、导出过名单的记录 */
export const accessLog = rosterSchema.table("access_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id").notNull(),
  actorId: uuid("actor_id").notNull(),
  action: text("action").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
