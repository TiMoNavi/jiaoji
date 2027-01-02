import type { MaterialRuntime } from "./runtime";
import type { MaterialOwner } from "./types";
import { linkSnapshots, materials, media } from "../db";
import { and, eq, gt, ne } from "drizzle-orm";
import { canRead, summarize } from "./metadata";
import { LinkError, normalizeLink } from "../fetch";
import { cachedLink } from "./read";
import { redactMaterial } from "../files";
import { addMaterial } from "./records";
import { accountOf, predicate, rowFor } from "./account";
import { AppError } from "@jiaoji/server";

async function readySnapshot(runtime: MaterialRuntime, owner: MaterialOwner, url: string) {
  const { db, deps } = runtime;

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
  const snapshot = await cachedLink(runtime, url);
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
  return { row, snapshot };
}

export async function submitLink(runtime: MaterialRuntime, owner: MaterialOwner, raw: string) {
  const { deps } = runtime;

  const url = normalizeLink(raw).href;
  let decoded: string;
  try {
    decoded = decodeURIComponent(url);
  } catch {
    throw new LinkError("blocked", "链接格式无效");
  }
  if (redactMaterial(decoded) !== decoded)
    throw new LinkError("blocked", "请先移除链接中的联系方式");
  const row = await addMaterial(runtime, owner, {
    kind: "link",
    status: "uploaded",
    url,
    verification: "submitted",
  });
  if (row.status !== "ready") await deps.enqueue({ id: row.id });
  return summarize(row);
}

async function presentSnapshot(
  db: MaterialRuntime["db"],
  url: string,
  purpose: "read" | "preview",
  { row, snapshot }: Awaited<ReturnType<typeof readySnapshot>>,
) {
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
}
export async function fetchLink(
  runtime: MaterialRuntime,
  owner: MaterialOwner,
  raw: string,
  purpose: "read" | "preview",
) {
  const { db } = runtime;

  try {
    const url = normalizeLink(raw).href;
    return await presentSnapshot(db, url, purpose, await readySnapshot(runtime, owner, url));
  } catch (error) {
    if (error instanceof LinkError)
      return { ok: false as const, reason: error.reason, message: error.message };
    throw error;
  }
}

export async function verifyLink(runtime: MaterialRuntime, owner: MaterialOwner, id: string) {
  const { deps, db } = runtime;

  const row = await rowFor(runtime, owner, id);
  if (!row.url || row.status !== "ready") throw new AppError("conflict", "链接尚未就绪");
  const source = new URL(row.url);
  const subject =
    source.hostname === "github.com" ? await deps.githubIdentity?.(owner.userId) : null;
  const account = await accountOf(runtime, owner.userId);
  const target =
    deps.profileURL && account?.handle
      ? new URL(`/p/${account.handle}`, deps.profileURL).href
      : null;
  const snapshot = await cachedLink(runtime, row.url);
  const accountLogin = source.pathname.split("/").filter(Boolean)[0];
  const verification =
    subject && subject.toLowerCase() === accountLogin?.toLowerCase()
      ? "oauth_verified"
      : target && snapshot?.content.backlinks.includes(target)
        ? "backlink_verified"
        : "submitted";
  await db.update(materials).set({ verification }).where(predicate(id, owner.userId));
  return { verification };
}
