/** roster 服务自己的表。改完跑 `pnpm db:generate roster` 生成本服务的迁移。 */
import {
  boolean,
  index,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/** 本服务的 Postgres schema；有学号等敏感信息，别的服务账号连不上 */
export const rosterSchema = pgSchema("roster");

export const rosters = rosterSchema.table("rosters", {
  eventId: uuid("event_id").primaryKey(),
  methods: jsonb("methods").$type<string[]>().notNull(),
  createdBy: uuid("created_by").notNull(),
  /** 旧名单默认直通。仅名单与只填资料互斥，不能悄悄改变用途。 */
  admits: boolean("admits").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const entries = rosterSchema.table(
  "entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id").notNull(),
    /** 再次导入时认出同一个人：学号、手机、邮箱摘要依次取第一个，都没有用姓名加单位 */
    identityKey: text("identity_key").notNull(),
    studentId: text("student_id"),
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

/** 主办方看过、导出过名单的记录 */
export const accessLog = rosterSchema.table("access_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id").notNull(),
  actorId: uuid("actor_id").notNull(),
  action: text("action").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
