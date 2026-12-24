/** agent 服务自己的表：对话、消息和工具调用。改完跑 `pnpm db:generate agent` 生成本服务的迁移。 */
import {
  bigint,
  boolean,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  uuid,
  pgSchema,
} from "drizzle-orm/pg-core";

/** 本服务的 Postgres schema；数据库账号只能碰它和 shared */
export const agentSchema = pgSchema("agent");

export const conversations = agentSchema.table("conversations", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  /** profile | event | people */
  module: text("module").notNull(),
  eventId: uuid("event_id"),
  title: text("title"),
  /** 流程状态：阶段、清单、待确认 */
  state: jsonb("state"),
  librechatConversationId: text("librechat_conversation_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export const messages = agentSchema.table("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  conversationId: uuid("conversation_id").references(() => conversations.id),
  seq: integer("seq"),
  role: text("role"),
  /** 已遮蔽联系方式的文本 */
  content: text("content"),
  attachments: uuid("attachments").array(),
  toolSummary: jsonb("tool_summary"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const agentRuns = agentSchema.table("agent_runs", {
  runId: uuid("run_id").primaryKey(),
  conversationId: uuid("conversation_id"),
  model: text("model"),
  tokensIn: integer("tokens_in"),
  tokensOut: integer("tokens_out"),
  costMicros: bigint("cost_micros", { mode: "number" }),
  status: text("status"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

/** 改过配置的助手在 LibreChat 里对应哪个 Agent（17 第 8 节） */
export const runtimeAgents = agentSchema.table("runtime_agents", {
  /** 助手编号 */
  ref: text("ref").primaryKey(),
  agentId: text("agent_id").notNull(),
  /** 建它时用的全部设置的摘要；对不上就要更新 */
  fingerprint: text("fingerprint").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

/** 模型读了什么、写了什么 */
export const toolCalls = agentSchema.table(
  "tool_calls",
  {
    runId: uuid("run_id").notNull(),
    seq: integer("seq").notNull(),
    tool: text("tool"),
    factsRead: text("facts_read").array(),
    factsWritten: text("facts_written").array(),
    materialsRead: uuid("materials_read").array(),
    ok: boolean("ok"),
    createdAt: timestamp("created_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.runId, t.seq] })],
);
