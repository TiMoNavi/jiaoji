import { AppError, imageType } from "@jiaoji/server";
import type { Hono } from "hono";
import type { MeContext } from "./context";

export const AVATAR_LIMIT = 256 * 1024;

export function avatarWriter({ account, home, clock, accounts }: MeContext) {
  async function setAvatar(userId: string, bytes: Uint8Array, contentType?: string) {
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

export function registerAvatarReader(
  api: Hono,
  { byHandle, access, viewerId, accounts }: MeContext,
) {
  api.get("/avatars/:handle", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const owner = await byHandle(c.req.param("handle"));
    const viewer = await viewerId(c);
    const permission = await access(viewer, owner);
    if (!permission) throw new AppError("not_found", "没有头像");
    const version = visibleAvatarVersion(permission, owner.avatarUpdatedAt);
    const requested = c.req.query("v");
    if (
      (version === null && owner.avatarUpdatedAt) ||
      (requested !== undefined && requested !== String(version))
    )
      throw new AppError("not_found", "没有头像");
    const { avatar: row } = await accounts.avatar({ user_id: owner.id });
    if (row && row.updated_at.getTime() !== version) throw new AppError("not_found", "没有头像");
    if (!row) {
      // 与个人画像页共用默认头像。头像 URL 可直接用于 img.src，避免空头像产生 404。
      return c.redirect("/avatars/default-circle.png", 302);
    }
    if (!permission.isOwner) {
      const latest = await byHandle(c.req.param("handle"));
      const allowed = latest.id === owner.id ? await access(viewer, latest) : null;
      if (!allowed || visibleAvatarVersion(allowed, latest.avatarUpdatedAt) !== version)
        throw new AppError("not_found", "没有头像");
    }
    return c.body(Buffer.from(row.base64, "base64"), 200, {
      "Content-Type": row.content_type,
      "X-Content-Type-Options": "nosniff",
    });
  });
}
