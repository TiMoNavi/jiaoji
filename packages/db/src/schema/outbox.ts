/**
 * 模块间通信（08 第 2.7 节）。与业务写入同一事务；由投递器发到消息总线。
 * topic 与 payload 的契约见 @jiaoji/schema 的 DOMAIN_EVENTS。
 */
import { bigserial, index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const outbox = pgTable(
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
