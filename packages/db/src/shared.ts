/**
 * 各服务共用的部分：事件发件箱、消费去重表（schema `shared`），以及列类型和枚举。
 * 业务表不放这里，放在各服务的 `services/<名字>/src/db.ts`。
 */
import { sql } from "drizzle-orm";
import {
  customType,
  pgEnum,
  bigserial,
  index,
  jsonb,
  primaryKey,
  text,
  timestamp,
  pgSchema,
} from "drizzle-orm/pg-core";
import { AUDIENCES, CONTACT_AUDIENCES } from "@jiaoji/schema";

export const sharedSchema = pgSchema("shared");

/** 需要 citext 扩展（迁移开头创建） */
export const citext = customType<{ data: string }>({
  dataType() {
    return "citext";
  },
});

export const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType() {
    return "bytea";
  },
});

export const audienceEnum = pgEnum("audience", AUDIENCES);
export const contactAudienceEnum = pgEnum("contact_audience", CONTACT_AUDIENCES);

export const outbox = sharedSchema.table(
  "outbox",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    topic: text("topic").notNull(),
    key: text("key").notNull(),
    payload: jsonb("payload").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  },
  (t) => [
    index("outbox_undelivered")
      .on(t.id)
      .where(sql`${t.deliveredAt} IS NULL`),
  ],
);

/** 消费者去重：同一事件对每个消费者只生效一次（13 第 5.4 节） */
export const processedEvents = sharedSchema.table(
  "processed_events",
  {
    consumer: text("consumer").notNull(),
    eventId: text("event_id").notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.consumer, t.eventId] })],
);
