import { and, eq, inArray } from "drizzle-orm";
import { AppError } from "@jiaoji/server";
import { ImageRef, type PhotoPurpose, type ProfileData } from "@jiaoji/schema";
import { facts } from "../db";
import type { FactRow } from "../model";
import type { ProfileRuntime } from "./runtime";

type Picture = { id: string; purpose: PhotoPurpose };
type Binding = Pick<FactRow, "blockType" | "role" | "data">;

export function purposeOf({
  blockType,
  role,
}: Pick<Binding, "blockType" | "role">): PhotoPurpose | undefined {
  if (blockType === "gallery") return role === "none" ? "avatar" : "gallery";
  if (blockType === "experience") return "experience";
  if (blockType === "projects" || blockType === "featured") return "project";
}

function photos(rows: Binding[]) {
  const found = new Map<string, Picture>();
  for (const row of rows) {
    const purpose = purposeOf(row);
    if (!purpose) continue;
    const image = ImageRef.safeParse((row.data as { image?: unknown })?.image);
    if (!image.success || !image.data.mediaId) continue;
    const id = image.data.mediaId;
    found.set(purpose + ":" + id, { id, purpose });
  }
  return found;
}

async function verify(runtime: ProfileRuntime, userId: string, items: Picture[]) {
  if (!items.length) return;
  const files = runtime.options.files;
  if (!files) throw new AppError("unavailable", "暂时无法核对照片，请稍后重试");
  if (items.length > 200) throw new AppError("validation_failed", "照片过多，请减少后再试");
  await files.checkPhotos({ user_id: userId, items });
}

/** 在数据库事务之外确认照片归属，在持锁发布时检查引用没有被替换。 */
export async function verifyDraftPhotos(runtime: ProfileRuntime, userId: string) {
  const rows = await runtime.db
    .select({ blockType: facts.blockType, role: facts.role, data: facts.data })
    .from(facts)
    .where(
      and(
        eq(facts.userId, userId),
        eq(facts.status, "confirmed"),
        inArray(facts.blockType, ["gallery", "experience", "projects", "featured"]),
      ),
    );
  const checked = photos(rows);
  await verify(runtime, userId, [...checked.values()]);
  return (rows: Binding[]) => {
    for (const key of photos(rows).keys())
      if (!checked.has(key)) throw new AppError("version_conflict", "照片已变化，请重新预览后发布");
  };
}

function withoutImages(profile: ProfileData): ProfileData {
  const facts = profile.facts
    .filter((f) => f.block !== "gallery")
    .map((f) => {
      const data = { ...f.data };
      delete data.image;
      return { ...f, data };
    });
  const owner = profile.owner.avatar?.mediaId
    ? { ...profile.owner, avatar: undefined }
    : profile.owner;
  return { ...profile, owner, facts };
}

/** 文件服务只核对用途映射。原图读取路由还会复验材料状态和当前读者。 */
export async function approvedPage(runtime: ProfileRuntime, userId: string, profile: ProfileData) {
  const bindings = profile.facts.map((f) => ({ blockType: f.block, data: f.data, role: f.role }));
  const items = [...photos(bindings).values()];
  if (!items.length) return profile;
  try {
    await verify(runtime, userId, items);
    return profile;
  } catch (error) {
    if (!(error instanceof AppError && error.code === "not_found"))
      console.warn("暂时无法核对照片，本次仅显示文字");
    return withoutImages(profile);
  }
}
