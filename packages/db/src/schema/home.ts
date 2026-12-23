/**
 * 个人主页：头像。
 *
 * profile_snapshots 是任务 21 之前的旧发布数据，2026-12-22 起代码不再读写（已发布画像只看
 * publications）。表和数据先保留，确认不需要后另开迁移删除。
 */
import { integer, jsonb, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { bytea } from "./_types";
import { users } from "./identity";
import { identitySchema, profileSchema } from "./namespaces";

export const userAvatars = identitySchema.table("user_avatars", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  contentType: text("content_type").notNull(),
  bytes: bytea("bytes").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const profileSnapshots = profileSchema.table("profile_snapshots", {
  userId: uuid("user_id")
    .primaryKey(),
  /** 渲染画像用的数据，写入前已把联系方式换成占位符 */
  data: jsonb("data").$type<Record<string, unknown>>().notNull(),
  version: integer("version").notNull().default(1),
  publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
});
