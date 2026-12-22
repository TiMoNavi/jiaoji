import type { IDENTITY_INTERNAL, InternalApi } from "@jiaoji/schema";
import { createIdentityApi } from "../account/public";
import { randomUUID } from "node:crypto";
import {
  linkSnapshots,
  materialChunks,
  materialRedactions,
  materials,
  media,
  outbox,
} from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import { canSee, usableFor } from "@jiaoji/policy";
import { AgeBand, AiUse, DOMAIN_EVENTS, MaterialSummary } from "@jiaoji/schema";
import type { MaterialStatus as MaterialStatusSchema } from "@jiaoji/schema";
import { and, asc, count, desc, eq, gt, gte, lt, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { AppError } from "../app";
import { LinkError, normalizeLink } from "./fetch";
import { createMaterialRedactor, MAX_MATERIALS, redactMaterial, sha256 } from "./files";
import type { MaterialStorage } from "./files";
import { LinkContent } from "./links";
import type { createLinkReader } from "./links";
import type { DescribePhoto, MaterialParser } from "./parser";

export type MaterialOwner = { userId: string; ageBand?: AgeBand };
type Row = typeof materials.$inferSelect;
type MaterialStatus = z.infer<typeof MaterialStatusSchema>;
type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Job = { id: string };

const cacheTime = 24 * 60 * 60 * 1000;
const locator = z.record(z.string(), z.unknown());
const photoMeta = z.object({ blocks: z.array(z.string()).max(3), focus: z.string() });
const uuidPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

// 文件签发直传表单时就有 uploaded 记录，传输中断时甚至没有对象。
// 等工作进程确认接手后再让 AI 看见文件。链接提交时已经有可用的 URL。
export const submittedForAI = or(ne(materials.status, "uploaded"), eq(materials.kind, "link"));

/** 材料模块对账号的全部需要：状态、年龄段、主页短名 */
export type MaterialIdentity = Pick<InternalApi<typeof IDENTITY_INTERNAL>, "cards">;

export function createMaterialService(deps: {
  identity?: MaterialIdentity;
  db: Db;
  storage: MaterialStorage;
  enqueue: (job: Job) => Promise<unknown>;
  parser?: MaterialParser;
  describePhoto?: DescribePhoto;
  readLink?: ReturnType<typeof createLinkReader>;
  redactionKey?: Buffer;
  profileURL?: string;
  githubIdentity?: (userId: string) => Promise<string | null>;
}) {
  const { db, storage } = deps;
  const identity = deps.identity ?? createIdentityApi(db);
  const accountOf = async (userId: string) =>
    (await identity.cards({ ids: [userId] })).cards[0] ?? null;
  function predicate(id: string, userId: string) {
    return and(
      eq(materials.id, id),
      eq(materials.userId, userId),
      ne(materials.status, "withdrawn"),
    );
  }
  async function rowFor(owner: MaterialOwner, id: string, ai = false) {
    const [row] = await db.select().from(materials).where(predicate(id, owner.userId));
    if (!row || !canRead(row, owner, ai)) throw new AppError("not_found", "未找到材料");
    return row;
  }
  function statusEvent(tx: Transaction, row: Pick<Row, "id" | "userId">, status: MaterialStatus) {
    const topic = "material.status.changed";
    return tx.insert(outbox).values({
      topic,
      key: row.id,
      payload: DOMAIN_EVENTS[topic].parse({ material_id: row.id, user_id: row.userId, status }),
    });
  }
  async function addMaterial(
    owner: MaterialOwner,
    value: Omit<typeof materials.$inferInsert, "userId">,
  ) {
    // 账号归 identity，先问清楚再开事务
    const user = await accountOf(owner.userId);
    if (user?.status !== "active" || user.ageBand === "under14") {
      throw new AppError("forbidden", "当前账号无法提交材料");
    }
    return db.transaction(async (tx) => {
      // 同一个人的配额检查排队。用材料库自己的锁，不锁别的服务的账号行
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`material:${owner.userId}`}, 0))`,
      );
      const active = and(eq(materials.userId, owner.userId), ne(materials.status, "withdrawn"));
      if (value.url) {
        const [existing] = await tx
          .select()
          .from(materials)
          .where(and(active, eq(materials.url, value.url)))
          .limit(1);
        if (existing) return existing;
      }
      const [total] = await tx.select({ count: count() }).from(materials).where(active);
      if ((total?.count ?? 0) >= MAX_MATERIALS)
        throw new AppError("rate_limited", "每人最多提交 20 份材料");
      const [row] = await tx
        .insert(materials)
        .values({ ...value, userId: owner.userId })
        .returning();
      if (!row) throw new Error("材料创建失败");
      await statusEvent(tx, row, "uploaded");
      return row;
    });
  }
  async function setStatus(row: Row, status: MaterialStatus) {
    await db.transaction(async (tx) => {
      const [changed] = await tx
        .update(materials)
        .set({ status })
        .where(and(predicate(row.id, row.userId), ne(materials.status, status)))
        .returning();
      if (changed) await statusEvent(tx, changed, status);
    });
  }
  async function cachedLink(url: string) {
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
  async function readLink(url: string) {
    const cache = await cachedLink(url);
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
  async function list(owner: MaterialOwner, ai = false) {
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
  async function read(owner: MaterialOwner, id: string, range?: { from: number; to: number }) {
    const row = await rowFor(owner, id, true);
    if (row.status !== "ready") throw new AppError("conflict", "材料尚未就绪");
    const from = range?.from ?? 0;
    const to = range?.to ?? from + 6;
    if (from >= to) throw new AppError("validation_failed", "材料段号范围无效");
    const [total] = await db
      .select({ count: count() })
      .from(materialChunks)
      .where(eq(materialChunks.materialId, id));
    const chunks = await db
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
  async function describe(owner: MaterialOwner, id: string) {
    const row = await rowFor(owner, id, true);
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

  async function avatarImage(owner: MaterialOwner, id: string) {
    const row = await rowFor(owner, id, true);
    if (row.kind !== "photo" || row.status !== "ready")
      throw new AppError("conflict", "这张照片尚未就绪");
    const [image] = await db.select().from(media).where(eq(media.materialId, id));
    if (!image) throw new AppError("not_found", "未找到照片");
    if (image.moderation === "reject")
      throw new AppError("forbidden", "这张照片未通过内容检查，不能用作头像");
    const variants = z
      .object({
        variants: z.array(z.object({ width: z.number().int().positive(), key: z.string() })),
      })
      .parse(image.variants)
      .variants.toSorted((a, b) => a.width - b.width);
    for (const variant of variants) {
      if (!variant.key.startsWith(`media/${id}/`)) throw new AppError("not_found", "未找到照片");
      try {
        const bytes = await storage.read(variant.key, 256 * 1024);
        return {
          bytes,
          contentType: "image/webp" as const,
          filename: row.title,
          description: image.alt || image.caption || undefined,
          face_count: image.faceCount ?? 0,
        };
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== "payload_too_large") throw error;
      }
    }
    throw new AppError("payload_too_large", "照片处理后的头像仍超过 256KB");
  }

  return {
    list,
    read,
    describe,
    avatarImage,
    async createUpload(
      owner: MaterialOwner,
      input: {
        kind: "photo" | "file";
        mime: string;
        size_bytes: number;
        title: string;
        sha256: string;
      },
    ) {
      const id = randomUUID();
      const key = `uploads/${owner.userId}/${id}/original`;
      const upload = await storage.signUpload(key, input.mime, input.size_bytes);
      const row = await addMaterial(owner, {
        id,
        storageKey: key,
        mime: input.mime,
        sizeBytes: input.size_bytes,
        kind: input.kind,
        status: "uploaded",
        title: redactMaterial(input.title),
        sha256: Buffer.from(input.sha256, "hex"),
      });
      return { material: summarize(row), upload };
    },
    async completeUpload(owner: MaterialOwner, id: string) {
      const row = await rowFor(owner, id);
      if (!row.storageKey) throw new AppError("bad_request", "该材料没有上传文件");
      if (row.status !== "uploaded" && row.status !== "failed") return summarize(row);
      const header = await storage.head(row.storageKey).catch(() => {
        throw new AppError("conflict", "尚未确认文件上传完成");
      });
      if (header.size !== row.sizeBytes || header.mime !== row.mime) {
        throw new AppError("validation_failed", "上传文件的类型或大小与声明不一致");
      }
      await deps.enqueue({ id });
      return summarize(row);
    },
    async submitLink(owner: MaterialOwner, raw: string) {
      const url = normalizeLink(raw).href;
      let decoded: string;
      try {
        decoded = decodeURIComponent(url);
      } catch {
        throw new LinkError("blocked", "链接格式无效");
      }
      if (redactMaterial(decoded) !== decoded)
        throw new LinkError("blocked", "请先移除链接中的联系方式");
      const row = await addMaterial(owner, {
        kind: "link",
        status: "uploaded",
        url,
        verification: "submitted",
      });
      if (row.status !== "ready") await deps.enqueue({ id: row.id });
      return summarize(row);
    },
    async fetchLink(owner: MaterialOwner, raw: string, purpose: "read" | "preview") {
      try {
        const url = normalizeLink(raw).href;
        const [row] = await db
          .select()
          .from(materials)
          .where(
            and(
              eq(materials.url, url),
              eq(materials.userId, owner.userId),
              ne(materials.status, "withdrawn"),
            ),
          )
          .limit(1);
        if (!row || !canRead(row, owner, true)) throw new LinkError("blocked", "请先提交该链接");
        const snapshot = await cachedLink(url);
        if ((!snapshot || row.status !== "ready") && row.status !== "failed") {
          if (!snapshot && row.status === "ready") await deps.enqueue({ id: row.id });
          throw new LinkError("failed", "此链接正在读取，请稍后重试");
        }
        if (!snapshot || row.status !== "ready") {
          const [failure] = await db
            .select()
            .from(linkSnapshots)
            .where(and(eq(linkSnapshots.urlNorm, url), gt(linkSnapshots.expiresAt, new Date())));
          const reason = failure?.httpStatus === 429 ? "rate_limited" : "failed";
          throw new LinkError(
            reason,
            reason === "rate_limited" ? "来源站点限制了访问频率" : "暂时无法读取此链接",
          );
        }
        const { platform, title, description, points, text, cover } = snapshot.content;
        if (purpose === "preview") {
          const [image] = cover
            ? await db.select({ id: media.id }).from(media).where(eq(media.materialId, row.id))
            : [];
          return {
            ok: true as const,
            purpose,
            url,
            platform,
            title,
            description,
            cover: image ? { mediaId: image.id, alt: title ?? "" } : null,
          };
        }
        return {
          ok: true as const,
          purpose,
          material_id: row.id,
          snapshot_id: snapshot.id,
          url,
          platform,
          title,
          summary: (description ?? text).slice(0, 1500),
          points,
          verification: row.verification,
        };
      } catch (error) {
        if (error instanceof LinkError)
          return { ok: false as const, reason: error.reason, message: error.message };
        throw error;
      }
    },
    async verifyLink(owner: MaterialOwner, id: string) {
      const row = await rowFor(owner, id);
      if (!row.url || row.status !== "ready") throw new AppError("conflict", "链接尚未就绪");
      const source = new URL(row.url);
      const subject =
        source.hostname === "github.com" ? await deps.githubIdentity?.(owner.userId) : null;
      const account = await accountOf(owner.userId);
      const target =
        deps.profileURL && account?.handle
          ? new URL(`/p/${account.handle}`, deps.profileURL).href
          : null;
      const snapshot = await cachedLink(row.url);
      const accountLogin = source.pathname.split("/").filter(Boolean)[0];
      const verification =
        subject && subject.toLowerCase() === accountLogin?.toLowerCase()
          ? "oauth_verified"
          : target && snapshot?.content.backlinks.includes(target)
            ? "backlink_verified"
            : "submitted";
      await db.update(materials).set({ verification }).where(predicate(id, owner.userId));
      return { verification };
    },
    async withdraw(owner: MaterialOwner, id: string) {
      await db.transaction(async (tx) => {
        const [row] = await tx
          .update(materials)
          .set({ status: "withdrawn", withdrawnAt: new Date() })
          .where(predicate(id, owner.userId))
          .returning();
        if (!row) throw new AppError("not_found", "未找到材料");
        await tx.delete(materialChunks).where(eq(materialChunks.materialId, id));
        await tx.delete(materialRedactions).where(eq(materialRedactions.materialId, id));
        await statusEvent(tx, row, "withdrawn");
      });
      await deps.enqueue({ id });
    },
    async process({ id }: Job) {
      if (!uuidPattern.test(id)) return;
      const [row] = await db.select().from(materials).where(eq(materials.id, id));
      if (!row) return;
      if (row.status === "withdrawn") {
        const files = await db.select().from(media).where(eq(media.materialId, id));
        if (row.storageKey) await storage.delete(row.storageKey);
        for (const file of files) {
          const variants = z.object({ keys: z.array(z.string()).optional() }).parse(file.variants);
          for (const key of variants.keys ?? []) {
            if (key.startsWith(`media/${id}/`)) await storage.delete(key);
          }
        }
        await db.delete(media).where(eq(media.materialId, id));
        return;
      }
      if (row.status === "ready" && (!row.url || (await cachedLink(row.url)))) return;
      const ownedObjects: string[] = [];
      try {
        await setStatus(row, row.kind === "link" ? "parsing" : "scanning");
        let pages: { page?: number; text: string }[] = [];
        let image: typeof media.$inferInsert | undefined;
        let details: Partial<typeof materials.$inferInsert> = {};
        const { redactionKey, parser, describePhoto } = deps;
        if (!redactionKey) throw new Error("材料遮蔽密钥尚未配置");
        const redactor = createMaterialRedactor(redactionKey, id);
        if (row.kind === "link" && row.url) {
          const link = await readLink(row.url);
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
        } else {
          if (!parser || !row.storageKey || !row.mime || !row.sha256)
            throw new Error("文档解析服务尚未配置");
          const bytes = await storage.read(row.storageKey);
          const hash = sha256(bytes);
          if (bytes.length !== row.sizeBytes || !hash.equals(row.sha256))
            throw new Error("上传内容验证失败");
          if (row.kind === "photo") {
            const data = await parser.image(bytes, row.mime);
            await setStatus(row, "parsing");
            if (!describePhoto) throw new Error("视觉接口尚未配置");
            const variant = data.variants.at(-1);
            if (!variant) throw new Error("照片解析结果为空");
            const sample = Buffer.from(variant.webp, "base64");
            const description = await describePhoto(sample);
            const variants = await Promise.all(
              data.variants.map(async ({ width, webp }, seq) => {
                const bytes = Buffer.from(webp, "base64");
                const key = `media/${id}/${sha256(bytes).toString("hex")}/${seq}.webp`;
                await storage.write(key, bytes, "image/webp");
                ownedObjects.push(key);
                return { width, key };
              }),
            );
            image = {
              materialId: id,
              width: data.width,
              height: data.height,
              faceCount: data.face_count,
              moderation: description.moderation,
              caption: redactor.text(description.caption).slice(0, 200),
              alt: redactor.text(description.alt).slice(0, 200),
              variants: {
                keys: variants.map(({ key }) => key),
                variants,
                description: {
                  focus: redactor.text(description.focus),
                  blocks: description.suggested_blocks.map((block) => redactor.text(block)),
                },
              },
            };
          } else {
            pages = (await parser.document(bytes, row.mime)).pages;
            if (!pages.some((page) => page.text.trim())) throw new Error("未能从文档中提取正文");
            await setStatus(row, "parsing");
          }
        }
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
        const committed = await db.transaction(async (tx) => {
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
        await setStatus(row, "failed");
        throw error;
      }
    },
  };
}

export type MaterialService = ReturnType<typeof createMaterialService>;

function canRead(row: Row, owner: MaterialOwner, ai: boolean) {
  if (row.userId !== owner.userId || row.status === "withdrawn") return false;
  const ownerAgeBand = AgeBand.parse(owner.ageBand ?? "unknown");
  const policy = {
    audience: row.audience,
    aiUse: z.array(AiUse).parse(row.aiUse),
    eventId: null,
    status: "confirmed" as const,
  };
  return (
    canSee({ kind: "owner", userId: owner.userId }, { ownerAgeBand, sharedEvent: false }, policy) &&
    (!ai || usableFor("build", policy, { ownerAgeBand, matchConsent: false }))
  );
}

function summarize(row: Row) {
  return MaterialSummary.parse({
    id: row.id,
    kind: row.kind,
    status: row.status,
    title: row.title,
    mime: row.mime ?? undefined,
    url: row.url ?? undefined,
    platform: row.platform ?? undefined,
    verification: row.verification ?? undefined,
    created_at: row.createdAt.toISOString(),
    error: row.status === "failed" ? "暂时无法处理该材料" : undefined,
  });
}
