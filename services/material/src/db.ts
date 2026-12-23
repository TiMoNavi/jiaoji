/** material 服务自己的表：材料、链接和照片。改完跑 `pnpm db:generate material` 生成本服务的迁移。 */
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  uuid,
  pgSchema,
} from "drizzle-orm/pg-core";
import { audienceEnum, bytea } from "@jiaoji/db/shared";

/** 本服务的 Postgres schema；数据库账号只能碰它和 shared */
export const materialSchema = pgSchema("material");

export const materials = materialSchema.table(
  "materials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    /** file | link | photo */
    kind: text("kind").notNull(),
    /** uploaded | scanning | parsing | ready | failed | withdrawn */
    status: text("status").notNull(),
    title: text("title"),
    mime: text("mime"),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    sha256: bytea("sha256"),
    /** 私有桶中的对象键 */
    storageKey: text("storage_key"),
    url: text("url"),
    platform: text("platform"),
    /** submitted | oauth_verified | backlink_verified */
    verification: text("verification"),
    audience: audienceEnum("audience").notNull().default("owner"),
    aiUse: text("ai_use")
      .array()
      .notNull()
      .default(sql`'{build}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
  },
  (t) => [
    check("materials_kind_check", sql`${t.kind} IN ('file','link','photo')`),
    check(
      "materials_status_check",
      sql`${t.status} IN ('uploaded','scanning','parsing','ready','failed','withdrawn')`,
    ),
  ],
);

/** 解析后的正文（已遮蔽联系方式），按页或段 */
export const materialChunks = materialSchema.table(
  "material_chunks",
  {
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    locator: jsonb("locator"),
    text: text("text"),
  },
  (t) => [primaryKey({ columns: [t.materialId, t.seq] })],
);

/** 遮蔽掉的联系方式，等待用户决定是否保存 */
export const materialRedactions = materialSchema.table("material_redactions", {
  materialId: uuid("material_id")
    .notNull()
    .references(() => materials.id, { onDelete: "cascade" }),
  placeholder: text("placeholder").notNull(),
  kind: text("kind").notNull(),
  valueCiphertext: bytea("value_ciphertext"),
});

/** 抓取缓存（按规范化 URL，多人共享） */
export const linkSnapshots = materialSchema.table("link_snapshots", {
  urlNorm: text("url_norm").primaryKey(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
  httpStatus: integer("http_status"),
  contentHash: bytea("content_hash"),
  og: jsonb("og"),
  markdownKey: text("markdown_key"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
});

export const media = materialSchema.table("media", {
  id: uuid("id").primaryKey().defaultRandom(),
  materialId: uuid("material_id").references(() => materials.id),
  /** 各尺寸的对象键 */
  variants: jsonb("variants"),
  width: integer("width"),
  height: integer("height"),
  caption: text("caption"),
  alt: text("alt"),
  faceCount: integer("face_count"),
  /** pending | pass | reject */
  moderation: text("moderation"),
});
