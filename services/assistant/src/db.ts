/** assistant 服务自己的表。改完跑 `pnpm db:generate assistant` 生成本服务的迁移。 */
import {
  boolean,
  index,
  integer,
  pgSchema,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

/** 本服务的 Postgres schema；数据库账号只能碰它和 shared */
export const assistantSchema = pgSchema("assistant");

/** 主办方改过的助手配置。没改过的活动没有行，用代码里的模板默认值 */
export const assistants = assistantSchema.table(
  "assistants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id").notNull(),
    preset: text("preset").notNull(),
    name: text("name").notNull(),
    instructions: text("instructions").notNull(),
    capabilities: text("capabilities").array().notNull(),
    enabled: boolean("enabled").notNull(),
    version: integer("version").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (t) => [unique("assistants_event_preset").on(t.eventId, t.preset)],
);

/** 谁用了什么能力。不记输入输出，也不记用户编号 */
export const capabilityCalls = assistantSchema.table(
  "capability_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** 助手编号，或 `preset:<模板>` */
    assistant: text("assistant").notNull(),
    eventId: uuid("event_id"),
    conversationId: text("conversation_id").notNull(),
    capability: text("capability").notNull(),
    tool: text("tool").notNull(),
    /** ok 执行了 | denied 没授权 | failed 执行出错 */
    outcome: text("outcome").notNull(),
    durationMs: integer("duration_ms").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("capability_calls_event").on(t.eventId, t.createdAt)],
);
