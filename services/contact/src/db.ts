/** contact 服务自己的表：联系方式。推荐链路绝不读取这些表。改完跑 `pnpm db:generate contact` 生成本服务的迁移。 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  text,
  timestamp,
  index,
  uniqueIndex,
  uuid,
  pgSchema,
} from "drizzle-orm/pg-core";
import { bytea, contactAudienceEnum } from "@jiaoji/db/shared";

/** 本服务的 Postgres schema；数据库账号只能碰它和 shared */
export const contactSchema = pgSchema("contact");

export const contactChannels = contactSchema.table("contact_channels", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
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

/** 图片一项一行。种类由共享说明校验，增加种类不需要改表。 */
export const contactQrCodes = contactSchema.table(
  "contact_qr_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    kind: text("kind").notNull(),
    bytes: bytea("bytes").notNull(),
    // 历史图片原样迁移，服务在本人首次设置受众时转存为密文。
    encrypted: boolean("encrypted").notNull().default(true),
    // 空值表示沿用旧版“仅本人保存”，和本人新选的“只有自己”分开。
    audience: contactAudienceEnum("audience"),
  },
  (t) => [
    uniqueIndex("contact_qr_user_kind").on(t.userId, t.kind),
    check("contact_qr_audience", sql`${t.audience} IS NULL OR ${t.audience} <> 'public'`),
    check("contact_qr_legacy", sql`${t.encrypted} OR ${t.audience} IS NULL`),
  ],
);

export const contactGrants = contactSchema.table(
  "contact_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requesterId: uuid("requester_id").notNull(),
    targetId: uuid("target_id").notNull(),
    eventId: uuid("event_id"),
    /** 只存编号。旧请求和从普通名册、主页发起的请求没有推荐来源。 */
    recommendationId: uuid("recommendation_id"),
    requestId: uuid("request_id"),
    requesterAdmissionId: uuid("requester_admission_id"),
    targetAdmissionId: uuid("target_admission_id"),
    message: text("message"),
    /** 有无申请理由都可补充一次，不按文字内容推断使用次数。 */
    supplemented: boolean("supplemented").notNull().default(false),
    /** 保留旧版空白申请记录，发送额度按本场当天全部申请计算。 */
    initiallyBlank: boolean("initially_blank").notNull().default(false),
    /** request | qr_mutual */
    via: text("via").notNull(),
    /** pending | accepted | ignored | revoked | disconnected（好友解除，保留曾经同意的统计） */
    status: text("status").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("contact_request_replay")
      .on(t.requesterId, t.requestId)
      .where(sql`${t.requestId} IS NOT NULL`),
    index("contact_retention_events")
      .on(t.eventId)
      .where(sql`${t.eventId} IS NOT NULL`),
    index("contact_daily_requests")
      .on(t.requesterId, t.eventId, t.createdAt)
      .where(sql`${t.via} = 'request'`),
    index("contact_pending_targets")
      .on(t.targetId, t.eventId)
      .where(sql`${t.status} = 'pending' AND ${t.via} = 'request'`),
    uniqueIndex("one_active_grant")
      .on(
        sql`LEAST(${t.requesterId}, ${t.targetId})`,
        sql`GREATEST(${t.requesterId}, ${t.targetId})`,
      )
      .where(sql`${t.status} IN ('pending','accepted')`),
  ],
);

/** 只累计已经和个人解除关联的介绍。保留中的介绍由复盘查询合并计数。 */
export const introductionTotals = contactSchema.table(
  "introduction_totals",
  {
    eventId: uuid("event_id").primaryKey(),
    sent: integer("sent").notNull(),
    accepted: integer("accepted").notNull(),
  },
  (t) => [
    check("introduction_counts_valid", sql`${t.accepted} >= 0 AND ${t.sent} >= ${t.accepted}`),
  ],
);

export const contactAccessLog = contactSchema.table("contact_access_log", {
  viewerId: uuid("viewer_id"),
  ownerId: uuid("owner_id"),
  channelId: uuid("channel_id"),
  context: text("context"),
  at: timestamp("at", { withTimezone: true }).defaultNow(),
});
