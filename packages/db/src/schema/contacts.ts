/**
 * 联系方式（08 第 2.4 节；07）。24 在此基础上增量修改。
 * 注意：contact_channels 没有 ai_use 列——从结构上保证 AI 读不到联系方式。
 */
import { sql } from "drizzle-orm";
import { pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { bytea, contactAudienceEnum } from "./_types";
import { users } from "./identity";

export const contactChannels = pgTable("contact_channels", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  /** wechat_id | wechat_qr | phone | email | feishu | group_qr … */
  kind: text("kind").notNull(),
  label: text("label"),
  /** 信封加密 */
  valueCiphertext: bytea("value_ciphertext"),
  mediaId: uuid("media_id"),
  audience: contactAudienceEnum("audience").notNull(),
  /** 群二维码等 */
  expiresAt: timestamp("expires_at", { withTimezone: true }),
});

/** 联系方式二维码独立保存，图片不会进入材料解析或 AI 对话。 */
export const contactQrCodes = pgTable("contact_qr_codes", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  wechat: bytea("wechat"),
  social: bytea("social"),
});

export const contactGrants = pgTable(
  "contact_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requesterId: uuid("requester_id").notNull(),
    targetId: uuid("target_id").notNull(),
    eventId: uuid("event_id"),
    message: text("message"),
    /** request | qr_mutual */
    via: text("via").notNull(),
    /** pending | accepted | ignored | revoked */
    status: text("status").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("one_active_grant")
      .on(
        sql`LEAST(${t.requesterId}, ${t.targetId})`,
        sql`GREATEST(${t.requesterId}, ${t.targetId})`,
      )
      .where(sql`${t.status} IN ('pending','accepted')`),
  ],
);

export const contactAccessLog = pgTable("contact_access_log", {
  viewerId: uuid("viewer_id"),
  ownerId: uuid("owner_id"),
  channelId: uuid("channel_id"),
  context: text("context"),
  at: timestamp("at", { withTimezone: true }).defaultNow(),
});
