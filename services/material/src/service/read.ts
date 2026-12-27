import type { MaterialRuntime } from "./runtime";
import { linkSnapshots, materialChunks, materialRedactions, materials, media } from "../db";
import { and, asc, count, desc, eq, gt, gte, lt, ne } from "drizzle-orm";
import { LinkContent } from "../links";
import { cacheTime, canRead, locator, photoMeta, submittedForAI, summarize } from "./metadata";
import { sha256 } from "../files";
import type { MaterialOwner } from "./types";
import { rowFor } from "./account";
import { AppError } from "@jiaoji/server";
import type { PhotoPurpose } from "@jiaoji/schema";
import { readPhotoVariant } from "./photo-image";

async function textChunks(runtime: MaterialRuntime, id: string, from: number, to: number) {
  const { db } = runtime;

  return db
    .select({
      seq: materialChunks.seq,
      locator: materialChunks.locator,
      text: materialChunks.text,
    })
    .from(materialChunks)
    .where(
      and(
        eq(materialChunks.materialId, id),
        gte(materialChunks.seq, from),
        lt(materialChunks.seq, to),
      ),
    )
    .orderBy(asc(materialChunks.seq))
    .limit(6);
}

export async function cachedLink(runtime: MaterialRuntime, url: string) {
  const { db, storage } = runtime;

  const [row] = await db
    .select()
    .from(linkSnapshots)
    .where(and(eq(linkSnapshots.urlNorm, url), gt(linkSnapshots.expiresAt, new Date())));
  if (!row?.og) return null;
  return {
    id: Buffer.from(row.contentHash ?? []).toString("hex"),
    content: LinkContent.parse({
      ...locator.parse(row.og),
      text: row.markdownKey
        ? (await storage.read(row.markdownKey, 1024 * 1024)).toString("utf8")
        : "",
    }),
  };
}

export async function readLink(runtime: MaterialRuntime, url: string) {
  const { deps, storage, db } = runtime;

  const cache = await cachedLink(runtime, url);
  if (cache) return cache.content;
  if (!deps.readLink) throw new Error("外链读取服务尚未配置");
  const content = await deps.readLink(url);
  const { text, ...metadata } = content;
  const hash = sha256(Buffer.from(JSON.stringify(content)));
  const markdownKey = `links/${hash.toString("hex")}.md`;
  await storage.write(markdownKey, Buffer.from(text), "text/markdown");
  const now = new Date();
  const values = {
    contentHash: hash,
    og: metadata,
    httpStatus: 200,
    fetchedAt: now,
    expiresAt: new Date(now.getTime() + cacheTime),
    markdownKey,
  };
  await db
    .insert(linkSnapshots)
    .values({ urlNorm: url, ...values })
    .onConflictDoUpdate({ target: linkSnapshots.urlNorm, set: values });
  return content;
}

export async function list(runtime: Pick<MaterialRuntime, "db">, owner: MaterialOwner, ai = false) {
  const { db } = runtime;

  const rows = await db
    .select()
    .from(materials)
    .where(
      and(
        eq(materials.userId, owner.userId),
        ne(materials.status, "withdrawn"),
        ai ? submittedForAI : undefined,
      ),
    )
    .orderBy(desc(materials.createdAt));
  return Promise.all(
    rows
      .filter((row) => canRead(row, owner, ai))
      .map(async (row) => {
        const item = summarize(row);
        if (row.status === "ready") {
          const [result] = await db
            .select({ total: count() })
            .from(materialChunks)
            .where(eq(materialChunks.materialId, row.id));
          item.chunks = result?.total ?? 0;
        }
        return item;
      }),
  );
}

export async function read(
  runtime: MaterialRuntime,
  owner: MaterialOwner,
  id: string,
  range?: { from: number; to: number },
) {
  const { db } = runtime;

  const row = await rowFor(runtime, owner, id, true);
  if (row.status !== "ready") throw new AppError("conflict", "材料尚未就绪");
  const from = range?.from ?? 0;
  const to = range?.to ?? from + 6;
  if (from >= to) throw new AppError("validation_failed", "材料段号范围无效");
  const [total] = await db
    .select({ count: count() })
    .from(materialChunks)
    .where(eq(materialChunks.materialId, id));
  const chunks = await textChunks(runtime, id, from, to);
  const redactions = await db
    .select({ placeholder: materialRedactions.placeholder, kind: materialRedactions.kind })
    .from(materialRedactions)
    .where(eq(materialRedactions.materialId, id));
  const text = chunks.map((chunk) => chunk.text).join("\n");
  const last = chunks.at(-1);
  const next = last ? last.seq + 1 : null;
  return {
    id,
    title: row.title,
    total_chunks: total?.count ?? 0,
    chunks: chunks.map((chunk) => ({
      ...chunk,
      text: chunk.text ?? "",
      locator: locator.parse(chunk.locator ?? {}),
    })),
    redactions: redactions.filter(({ placeholder }) => text.includes(placeholder)),
    next: next !== null && next < (total?.count ?? 0) ? next : null,
  };
}

export async function describe(runtime: MaterialRuntime, owner: MaterialOwner, id: string) {
  const { db } = runtime;

  const row = await rowFor(runtime, owner, id, true);
  if (row.kind !== "photo" || row.status !== "ready")
    throw new AppError("conflict", "照片尚未就绪");
  const [image] = await db.select().from(media).where(eq(media.materialId, id));
  if (!image) throw new AppError("not_found", "未找到照片说明");
  const info = photoMeta.parse(locator.parse(image.variants).description);
  return {
    id,
    caption: image.caption,
    alt: image.alt,
    suggested_blocks: info.blocks,
    focus: info.focus,
    face_count: image.faceCount ?? 0,
    others_in_frame: (image.faceCount ?? 0) > 1,
    moderation: image.moderation,
  };
}

async function visiblePhoto(
  runtime: MaterialRuntime,
  owner: MaterialOwner,
  id: string,
  purpose?: PhotoPurpose,
) {
  // 本人明确选择图片不要求授权 AI 使用这张图；访谈工具仍要单独有 build 权限。
  const row = await rowFor(runtime, owner, id, purpose === undefined);
  if (row.kind !== "photo" || row.status !== "ready")
    throw new AppError("conflict", "照片尚未处理完成，请稍后重试或换一张照片");
  const [image] = await runtime.db.select().from(media).where(eq(media.materialId, row.id));
  if (!image) throw new AppError("not_found", "未找到照片");
  if (image.moderation === "reject")
    throw new AppError("forbidden", "这张照片未通过内容检查，请换一张照片");
  if (purpose && image.moderation !== "pass")
    throw new AppError("conflict", "照片仍在审核中，暂时不能放上主页，请稍后重试或换一张");
  return { row, image };
}
export async function avatarImage(
  runtime: MaterialRuntime,
  owner: MaterialOwner,
  id: string,
  purpose?: PhotoPurpose,
) {
  const { row, image } = await visiblePhoto(runtime, owner, id, purpose);
  const bytes = await readPhotoVariant(runtime.storage, row.id, image.variants, purpose);
  // 对象存储读取期间材料可能被撤回，或审核结果发生变化。
  const latest = await visiblePhoto(runtime, owner, row.id, purpose);
  if (latest.image.id !== image.id) throw new AppError("not_found", "照片已更新，请重新选择");
  return {
    bytes,
    approved_for: purpose,
    contentType: "image/webp" as const,
    filename: row.title,
    description: image.alt || image.caption || undefined,
    face_count: image.faceCount ?? 0,
  };
}
