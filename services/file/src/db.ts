/** file 服务自己的表。改完跑 `pnpm db:generate file` 生成本服务的迁移。 */
import type { PhotoPurpose } from "@jiaoji/schema";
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
    /** 入场批次和最初截止时间，重返或改期不能复用过期凭据。 */
    admissionId: uuid("admission_id"),
    deadline: timestamp("deadline", { withTimezone: true }),
    /** 同名文件按占位顺序判定版本，不能用扫描完成的顺序。 */
    revision: integer("revision").notNull().default(0),
    teamName: text("team_name"),
    name: text("name").notNull(),
    size: integer("size").notNull(),
    storageKey: text("storage_key").notNull(),
    status: text("status").$type<"pending" | "checked" | "ready">().notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    supersededAt: timestamp("superseded_at", { withTimezone: true }),
  },
  (t) => [
    index("files_scope_idx").on(t.scope, t.slot),
    index("files_uploader_idx").on(t.uploaderId),
  ],
);

/** 只存用途映射。材料服务持有图片，撤回后读旧编号仍会经过材料服务。 */
export const profileMedia = fileSchema.table(
  "profile_media",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    materialId: uuid("material_id").notNull(),
    purpose: text("purpose").$type<PhotoPurpose>().notNull(),
  },
  (t) => [index("profile_media_owner_idx").on(t.userId)],
);
