/** 身份与同意（08 第 2.1 节）。11 在此基础上增量修改。 */
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { citext } from "./_types";
import { identitySchema, profileSchema } from "./namespaces";

export const users = identitySchema.table(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** 主页地址（D4），大小写不敏感 */
    handle: citext("handle").unique(),
    handleChangedAt: timestamp("handle_changed_at", { withTimezone: true }),
    displayName: text("display_name").notNull(),
    /** 只存年龄段，不存出生年份（D5） */
    ageBand: text("age_band").notNull().default("unknown"),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("users_age_band_check", sql`${t.ageBand} IN ('under14','14to17','adult','unknown')`),
    check("users_status_check", sql`${t.status} IN ('active','suspended','deleting')`),
  ],
);

/** 用户完成进场资料填写后的权威副本，供登录分流和画像对话复用。 */
export const onboardingProfiles = profileSchema.table("onboarding_profiles", {
  userId: uuid("user_id")
    .primaryKey(),
  data: jsonb("data")
    .$type<{
      name: string;
      role: string;
      skills: string[];
      interests: string[];
      material: string;
    }>()
    .notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** 一个人多种登录方式 */
export const identities = identitySchema.table(
  "identities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    /** logto | wechat_mp | wechat_open | phone | email | github */
    provider: text("provider").notNull(),
    /** openid / 手机号哈希 / 邮箱哈希 / GitHub id */
    subject: text("subject").notNull(),
    /** 微信 unionid，用于合并账号 */
    unionId: text("union_id"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
  },
  (t) => [
    unique("identities_provider_subject_key").on(t.provider, t.subject),
    index("identities_union_id_idx")
      .on(t.unionId)
      .where(sql`${t.unionId} IS NOT NULL`),
  ],
);

export const handleRedirects = identitySchema.table(
  "handle_redirects",
  {
    handle: citext("handle").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("handle_redirects_user_idx").on(t.userId)],
);

export const identitySessions = identitySchema.table(
  "identity_sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    index("identity_sessions_user_idx").on(t.userId),
    index("identity_sessions_expiry_idx").on(t.expiresAt),
  ],
);

export const identityFlows = identitySchema.table(
  "identity_flows",
  {
    tokenHash: text("token_hash").primaryKey(),
    payload: text("payload").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("identity_flows_expiry_idx").on(t.expiresAt)],
);

export const identityRateLimits = identitySchema.table("identity_rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const consents = identitySchema.table(
  "consents",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    /** terms | privacy | match | guardian */
    purpose: text("purpose").notNull(),
    policyVersion: text("policy_version").notNull(),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.purpose, t.policyVersion] })],
);
