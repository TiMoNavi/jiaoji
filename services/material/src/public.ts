/** material 对其他模块开放的读接口（13 第 4 节）。只给本人的、可供 AI 使用的文本。 */
import { materialRedactions, media } from "./db";
import type { InternalApi, MATERIAL_INTERNAL } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { MaterialService } from "./service";
import { createMaterialTools } from "./tools";
import { materialChunks, materials } from "./db";
import { type Db } from "@jiaoji/db";
import { and, count, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { submittedForAI } from "./service/metadata";
export { submittedForAI };
export { redactMaterial } from "./files";

// 同一次查询校验授权和读取正文，避免先取到编号、撤回后还读到原文。
const body = sql<string>`string_agg(coalesce(${materialChunks.text}, ''), chr(10) order by ${materialChunks.seq})`;

async function materialTexts(db: Db, userId: string, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await db
    .select({ id: materials.id, text: body })
    .from(materials)
    .leftJoin(materialChunks, eq(materialChunks.materialId, materials.id))
    .where(
      and(
        eq(materials.userId, userId),
        eq(materials.status, "ready"),
        submittedForAI,
        inArray(materials.id, ids),
      ),
    )
    .groupBy(materials.id);
  return new Map(rows.map(({ id, text }) => [id, text]));
}

/** 本人提交且允许用于画像的资料，最多列最近十二份，摘要只取前两段。 */
async function materialDigest(db: Db, userId: string) {
  const rows = await db
    .select({
      id: materials.id,
      kind: materials.kind,
      status: materials.status,
      title: materials.title,
      url: materials.url,
      chunks: count(materialChunks.seq),
      excerpt: sql<string>`left(coalesce(${body} filter (where ${materialChunks.seq} < 2), ''), 800)`,
    })
    .from(materials)
    .leftJoin(
      materialChunks,
      and(eq(materialChunks.materialId, materials.id), eq(materials.status, "ready")),
    )
    .where(and(eq(materials.userId, userId), ne(materials.status, "withdrawn"), submittedForAI))
    .groupBy(materials.id)
    .orderBy(desc(materials.createdAt))
    .limit(12);
  return rows.map((item) => ({
    ...item,
    title: item.title ?? item.url ?? undefined,
    url: item.url ?? undefined,
    excerpt: item.status === "ready" ? item.excerpt : undefined,
  }));
}

export function createMaterialReader(db: Db) {
  return {
    materialTexts: materialTexts.bind(null, db),
    materialDigest: materialDigest.bind(null, db),
  };
}

export type { MaterialIdentity, MaterialService } from "./service";

/**
 * material 对其他服务的接口。正文和摘要只读库就能答；工具和照片要有完整的材料服务
 * （对象存储、解析器），没配时报暂时不可用。
 */
export function createMaterialApi(
  db: Db,
  runtime?: { service: MaterialService },
): InternalApi<typeof MATERIAL_INTERNAL> {
  const reader = createMaterialReader(db);
  function required() {
    if (!runtime) throw new AppError("unavailable", "材料功能还没有开通");
    return runtime;
  }
  return {
    async texts({ user_id, ids }) {
      const texts = await reader.materialTexts(user_id, ids);
      return { items: [...texts].map(([id, text]) => ({ id, text })) };
    },
    async digest({ user_id }) {
      return { items: await reader.materialDigest(user_id) };
    },
    async tool({ user_id, name, input }) {
      const tools = createMaterialTools(required().service);
      return { output: await tools[name]({ userId: user_id }, input) };
    },
    async avatarImage({ user_id, id, purpose }) {
      const image = await required().service.avatarImage({ userId: user_id }, id, purpose);
      return {
        approved_for: image.approved_for,
        base64: Buffer.from(image.bytes).toString("base64"),
        content_type: image.contentType,
        filename: image.filename ?? undefined,
        description: image.description,
        face_count: image.face_count,
      };
    },
  };
}

/**
 * 删掉一个人的材料：对象存储里的原件和缩略图、解析文本、遮蔽项、数据库行。
 * 先删对象再删行，中途失败重试时还找得到对象键。共享的抓取缓存按过期时间清理。
 */
export async function eraseMaterials(
  db: Pick<Db, "select" | "delete">,
  storage: { delete: (key: string) => Promise<unknown> },
  userId: string,
) {
  const rows = await db
    .select({ id: materials.id, storageKey: materials.storageKey })
    .from(materials)
    .where(eq(materials.userId, userId));
  for (const row of rows) {
    const files = await db.select().from(media).where(eq(media.materialId, row.id));
    for (const file of files) {
      const keys = (file.variants as { keys?: string[] } | null)?.keys ?? [];
      for (const key of keys) {
        if (key.startsWith(`media/${row.id}/`)) await storage.delete(key);
      }
    }
    if (row.storageKey) await storage.delete(row.storageKey);
    await db.delete(media).where(eq(media.materialId, row.id));
    await db.delete(materialChunks).where(eq(materialChunks.materialId, row.id));
    await db.delete(materialRedactions).where(eq(materialRedactions.materialId, row.id));
  }
  await db.delete(materials).where(eq(materials.userId, userId));
}
