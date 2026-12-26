import { AppError, imageType } from "@jiaoji/server";
import type { Hono } from "hono";
import type { MeContext } from "./context";

export const AVATAR_LIMIT = 256 * 1024;

export function avatarWriter({ account, home, clock, accounts }: MeContext) {
  async function setAvatar(
    userId: string,
    bytes: Uint8Array,
    contentType?: string,
    materialId?: string,
  ) {
    const type = imageType(bytes);
    if (!bytes.length || bytes.byteLength > AVATAR_LIMIT || !type || type !== contentType)
      throw new AppError("validation_failed", "头像图片无效或超过 256KB");
    await account(userId);
    const updatedAt = clock();
    await accounts.saveAvatar({
      user_id: userId,
      content_type: type,
      base64: Buffer.from(bytes).toString("base64"),
      updated_at: updatedAt,
      material_id: materialId,
    });
    return home(userId);
  }
  return setAvatar;
}

export function registerAvatarChanges(
  api: Hono,
  { writer, accounts, home }: MeContext,
  setAvatar: ReturnType<typeof avatarWriter>,
) {
  api.put("/me/avatar", async (c) => {
    const userId = await writer(c);
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const type = imageType(bytes);
    if (!bytes.length || !type)
      throw new AppError("validation_failed", "请选一张 JPG、PNG 或 WebP 图片");
    return c.json(await setAvatar(userId, bytes, type));
  });
  api.delete("/me/avatar", async (c) => {
    const userId = await writer(c);
    await accounts.removeAvatar({ user_id: userId });
    return c.json(await home(userId));
  });
}

type Permission = NonNullable<Awaited<ReturnType<MeContext["access"]>>>;

/** 账户照片只能沿用发布时已有的版本。用过独立头像后，不再向他人回退。 */
export function visibleAvatarVersion(permission: Permission, updatedAt: Date | null) {
  if (!updatedAt) return null;
  if (permission.isOwner) return updatedAt.getTime();
  if (permission.customAvatar || !permission.at || !(updatedAt <= permission.at)) return null;
  return updatedAt.getTime();
}

type AccountAvatar = NonNullable<Awaited<ReturnType<MeContext["accounts"]["avatar"]>>["avatar"]>;
const missing = () => new AppError("not_found", "没有头像");

async function verifyMaterial(
  materials: MeContext["materials"],
  userId: string,
  row: AccountAvatar,
) {
  if (!row.material_id) return;
  if (!materials) throw new AppError("unavailable", "暂时无法核对头像来源，请稍后重试");
  const current = await materials
    .avatarImage({ user_id: userId, id: row.material_id, purpose: "avatar" })
    .catch((error: unknown) => {
      if (error instanceof AppError && error.code !== "unavailable") throw missing();
      throw new AppError("unavailable", "暂时无法核对头像来源，请稍后重试");
    });
  // 账户中保留的是确认时的版本。材料被撤回、改判或内容换过后，不能用旧副本兜底。
  if (
    current.approved_for !== "avatar" ||
    current.content_type !== row.content_type ||
    current.base64 !== row.base64
  )
    throw missing();
}

export function registerAvatarReader(
  api: Hono,
  { byHandle, access, viewerId, accounts, materials }: MeContext,
) {
  api.get("/avatars/:handle", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const owner = await byHandle(c.req.param("handle"));
    const viewer = await viewerId(c);
    const permission = await access(viewer, owner);
    if (!permission) throw missing();
    const version = visibleAvatarVersion(permission, owner.avatarUpdatedAt);
    const requested = c.req.query("v");
    if (
      (version === null && owner.avatarUpdatedAt) ||
      (requested !== undefined && requested !== String(version))
    )
      throw missing();
    const { avatar: row } = await accounts.avatar({ user_id: owner.id });
    if (row && row.updated_at.getTime() !== version) throw missing();
    if (!row) {
      // 与个人画像页共用默认头像。头像 URL 可直接用于 img.src，避免空头像产生 404。
      return c.redirect("/avatars/default-circle.png", 302);
    }
    await verifyMaterial(materials, owner.id, row);
    if (!permission.isOwner || row.material_id) {
      const latest = await byHandle(c.req.param("handle"));
      const allowed = latest.id === owner.id ? await access(viewer, latest) : null;
      if (!allowed || visibleAvatarVersion(allowed, latest.avatarUpdatedAt) !== version)
        throw missing();
    }
    return c.body(Buffer.from(row.base64, "base64"), 200, {
      "Content-Type": row.content_type,
      "X-Content-Type-Options": "nosniff",
    });
  });
}
