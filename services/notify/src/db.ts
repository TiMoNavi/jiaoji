import type { NotificationKind } from "@jiaoji/schema";
import {
  bigint,
  index,
  integer,
  pgSchema,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

export const notifySchema = pgSchema("notify");

const originColumns = () => ({
  sourceId: text("source_id").notNull(),
  eventId: uuid("event_id").notNull(),
  kind: text("kind").$type<NotificationKind>().notNull(),
  targetId: uuid("target_id").notNull(),
  version: bigint("version", { mode: "number" }).notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
});

export const notifications = notifySchema.table(
  "notifications",
  {
    ...originColumns(),
    id: uuid("id").defaultRandom().primaryKey(),
    recipientId: uuid("recipient_id").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (t) => [
    unique("notifications_source_recipient").on(t.sourceId, t.recipientId),
    unique("notifications_target_version").on(
      t.eventId,
      t.kind,
      t.targetId,
      t.version,
      t.recipientId,
    ),
    index("notifications_inbox").on(t.recipientId, t.eventId, t.occurredAt, t.id),
  ],
);

/** 先在消费事务持久化，外部服务暂时不可用时由投递循环继续补，不占用消费事务。 */
export const deliveryQueue = notifySchema.table(
  "delivery_queue",
  {
    ...originColumns(),
    sourceId: text("source_id").primaryKey(),
    /** null 按种类查当前受众。导出提醒仅发管理者，其他广播仅发本场成员。空名单不发。 */
    recipientIds: uuid("recipient_ids").array(),
    retryAt: timestamp("retry_at", { withTimezone: true }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    revision: integer("revision").notNull().default(0),
  },
  (t) => [
    index("delivery_queue_due").on(t.retryAt, t.sourceId),
    index("delivery_queue_event").on(t.eventId),
  ],
);

export type Job = typeof deliveryQueue.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
