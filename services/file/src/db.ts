/** file 服务自己的表。改完跑 `pnpm db:generate file` 生成本服务的迁移。 */
import { index, integer, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";

/** 本服务的 Postgres schema；数据库账号只能碰它和 shared */
export const fileSchema = pgSchema("file");

export const files = fileSchema.table(
  "files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** 板块实例和里面的一项，归 activity 服务，这里只记编号 */
    scope: uuid("scope").notNull(),
    slot: uuid("slot").notNull(),
    eventId: uuid("event_id").notNull(),
    uploaderId: uuid("uploader_id").notNull(),
    teamName: text("team_name"),
    name: text("name").notNull(),
    size: integer("size").notNull(),
    storageKey: text("storage_key").notNull(),
    status: text("status").$type<"pending" | "ready">().notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    supersededAt: timestamp("superseded_at", { withTimezone: true }),
  },
  (t) => [
    index("files_scope_idx").on(t.scope, t.slot),
    index("files_uploader_idx").on(t.uploaderId),
  ],
);
