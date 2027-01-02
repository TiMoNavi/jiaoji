import type { MaterialRuntime } from "./runtime";
import type { MaterialPage, ParsedMaterial, Redactor } from "./processing-types";
import { linkSnapshots, materialChunks, materialRedactions, materials, media } from "../db";
import { cachedLink, readLink } from "./read";
import type { Job, Row } from "./types";
import { createMaterialRedactor, sha256 } from "../files";
import { parsePhoto } from "./photos";
import { setStatus, statusEvent } from "./records";
import { predicate } from "./account";
import { eq } from "drizzle-orm";
import { uuidPattern } from "./metadata";
import { removeWithdrawn } from "./cleanup";
import { LinkError } from "../fetch";

async function parseSubmittedLink(
  runtime: MaterialRuntime,
  id: string,
  url: string,
): Promise<ParsedMaterial> {
  let pages: { page?: number; text: string }[] = [];
  let image: typeof media.$inferInsert | undefined;
  let details: Partial<typeof materials.$inferInsert> = {};
  const link = await readLink(runtime, url);
  pages = [{ text: link.text }];
  details = { title: link.title, platform: link.platform };
  if (link.cover) {
    image = {
      materialId: id,
      variants: { keys: [link.cover.key] },
      alt: (link.title ?? "").slice(0, 200),
      moderation: "pending",
    };
  }
  return { pages, image, details };
}

async function extractMaterial(runtime: MaterialRuntime, row: Row, ownedObjects: string[]) {
  const { deps, storage } = runtime;

  const id = row.id;
  const { redactionKey, parser, describePhoto } = deps;
  if (!redactionKey) throw new Error("材料遮蔽密钥尚未配置");
  const redactor = createMaterialRedactor(redactionKey, id);
  if (row.kind === "link" && row.url)
    return { parsed: await parseSubmittedLink(runtime, id, row.url), redactor };
  if (!parser || !row.storageKey || !row.mime || !row.sha256)
    throw new Error("文档解析服务尚未配置");
  const bytes = await storage.read(row.storageKey);
  const hash = sha256(bytes);
  if (bytes.length !== row.sizeBytes || !hash.equals(row.sha256))
    throw new Error("上传内容验证失败");
  if (row.kind === "photo") {
    const image = await parsePhoto(
      runtime,
      row,
      bytes,
      row.mime,
      parser,
      redactor,
      describePhoto,
      ownedObjects,
    );
    return { parsed: { image, pages: [], details: {} }, redactor };
  }
  const pages = (await parser.document(bytes, row.mime)).pages;
  if (!pages.some((page) => page.text.trim())) throw new Error("未能从文档中提取正文");
  await setStatus(runtime, row, "parsing");
  return { parsed: { image: undefined, pages, details: {} }, redactor };
}

function redactedChunks(id: string, pages: MaterialPage[], redactor: Redactor) {
  const chunks: (typeof materialChunks.$inferInsert)[] = [];
  for (const { page, text } of pages) {
    const redacted = redactor.text(text);
    for (let offset = 0; offset < redacted.length && chunks.length < 200; offset += 1800) {
      chunks.push({
        materialId: id,
        seq: chunks.length,
        locator: page ? { page } : {},
        text: redacted.slice(offset, offset + 1800),
      });
    }
  }
  return chunks;
}

async function storeParsed(
  runtime: MaterialRuntime,
  row: Row,
  parsed: ParsedMaterial,
  redactor: Redactor,
) {
  const { db } = runtime;

  const id = row.id;
  const { image, details, pages } = parsed;
  const chunks = redactedChunks(id, pages, redactor);
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(materials)
      .set({ ...details, status: "ready" })
      .where(predicate(id, row.userId))
      .returning();
    if (!updated) return false;
    await tx.delete(materialChunks).where(eq(materialChunks.materialId, id));
    await tx.delete(materialRedactions).where(eq(materialRedactions.materialId, id));
    await tx.delete(media).where(eq(media.materialId, id));
    if (chunks.length) await tx.insert(materialChunks).values(chunks);
    const redactions = redactor.entries();
    if (redactions.length)
      await tx
        .insert(materialRedactions)
        .values(redactions.map((entry) => ({ ...entry, materialId: id })));
    if (image) await tx.insert(media).values(image);
    await statusEvent(tx, row, "ready");
    return true;
  });
}

export async function processMaterial(runtime: MaterialRuntime, { id }: Job) {
  const { db, storage } = runtime;

  if (!uuidPattern.test(id)) return;
  const [row] = await db.select().from(materials).where(eq(materials.id, id));
  if (!row) return;
  if (row.status === "withdrawn") {
    await removeWithdrawn(runtime, id, row);
    return;
  }
  if (row.status === "ready" && (!row.url || (await cachedLink(runtime, row.url)))) return;
  const ownedObjects: string[] = [];
  try {
    await setStatus(runtime, row, row.kind === "link" ? "parsing" : "scanning");
    const { parsed, redactor } = await extractMaterial(runtime, row, ownedObjects);
    const committed = await storeParsed(runtime, row, parsed, redactor);
    if (!committed) await Promise.allSettled(ownedObjects.map((key) => storage.delete(key)));
  } catch (error) {
    await Promise.allSettled(ownedObjects.map((key) => storage.delete(key)));
    if (error instanceof LinkError && error.reason === "rate_limited" && row.url) {
      const values = { httpStatus: 429, expiresAt: new Date(Date.now() + 60_000), og: null };
      await db
        .insert(linkSnapshots)
        .values({ urlNorm: row.url, ...values })
        .onConflictDoUpdate({ target: linkSnapshots.urlNorm, set: values });
    }
    await setStatus(runtime, row, "failed");
    throw error;
  }
}
