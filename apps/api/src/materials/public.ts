/** material 对其他模块开放的读接口（13 第 4 节）。只给本人的、可供 AI 使用的文本。 */
import { materialRedactions, media } from "@jiaoji/db";
import { materialChunks, materials, type Db } from "@jiaoji/db";
import { and, asc, desc, eq, inArray, ne, or } from "drizzle-orm";

// 文件签发直传表单时就有 uploaded 记录，传输中断时甚至没有对象。
// 等工作进程确认接手后再让 AI 看见文件。链接提交时已经有可用的 URL。
export const submittedForAI = or(ne(materials.status, "uploaded"), eq(materials.kind, "link"));

export { redactMaterial } from "./files";

export function createMaterialReader(db: Db) {
  /** 本人的、已解析好的资料的正文（链接抓取的网页也在这里）；别人的资料、没解析好的、已撤回的都读不到 */
  async function materialTexts(userId: string, ids: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (!ids.length) return out;
    const rows = await db
      .select({ id: materials.id })
      .from(materials)
      .where(
        and(
          eq(materials.userId, userId),
          eq(materials.status, "ready"),
          inArray(materials.id, ids),
        ),
      );
    for (const { id } of rows) {
      const chunks = await db
        .select({ text: materialChunks.text })
        .from(materialChunks)
        .where(eq(materialChunks.materialId, id))
        .orderBy(asc(materialChunks.seq));
      out.set(id, chunks.map((c) => c.text ?? "").join("\n"));
    }
    return out;
  }

  /**
   * 本人交过的资料（文件、链接）：状态和开头一段正文。
   * 对方交了简历，模型一开口就该知道里面写了什么，不用等他问到才去翻；联系方式在入库时已经换成占位符。
   */
  async function materialDigest(userId: string) {
    const rows = await db
      .select({
        id: materials.id,
        kind: materials.kind,
        status: materials.status,
        title: materials.title,
        url: materials.url,
      })
      .from(materials)
      .where(and(eq(materials.userId, userId), ne(materials.status, "withdrawn"), submittedForAI))
      .orderBy(desc(materials.createdAt))
      .limit(12);
    const out = [];
    for (const m of rows) {
      let excerpt: string | undefined;
      let chunks = 0;
      if (m.status === "ready") {
        const parts = await db
          .select({ text: materialChunks.text })
          .from(materialChunks)
          .where(eq(materialChunks.materialId, m.id))
          .orderBy(asc(materialChunks.seq));
        chunks = parts.length;
        excerpt = parts
          .slice(0, 2)
          .map((c) => c.text ?? "")
          .join("\n")
          .slice(0, 800);
      }
      out.push({
        id: m.id,
        kind: m.kind,
        title: m.title ?? m.url ?? undefined,
        url: m.url ?? undefined,
        status: m.status,
        chunks,
        excerpt,
      });
    }
    return out;
  }

  return { materialTexts, materialDigest };
}

export type { MaterialService } from "./service";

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
