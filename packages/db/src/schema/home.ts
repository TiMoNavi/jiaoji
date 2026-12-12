/**
 * 个人主页：头像和已发布的画像快照。
 *
 * 画像快照是画像服务（任务 21）接入前的过渡：本人在主页点“发布”时，把渲染画像用的那份数据整份存下来，
 * 别人打开 /p/{handle} 看到的就是它。画像服务做好后由事实和版式组装的视图取代，这张表可以删。
 */
import { integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { bytea } from "./_types";
import { users } from "./identity";

export const userAvatars = pgTable("user_avatars", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  contentType: text("content_type").notNull(),
  bytes: bytea("bytes").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const profileSnapshots = pgTable("profile_snapshots", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** 渲染画像用的数据，写入前已把联系方式换成占位符 */
  data: jsonb("data").$type<Record<string, unknown>>().notNull(),
  version: integer("version").notNull().default(1),
  publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
});
