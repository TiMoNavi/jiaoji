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

export function registerAvatarReader(
  api: Hono,
  { byHandle, canSee, viewerId, accounts }: MeContext,
) {
  api.get("/avatars/:handle", async (c) => {
    const owner = await byHandle(c.req.param("handle"));
    if (!(await canSee(await viewerId(c), owner))) throw new AppError("not_found", "没有头像");
    const { avatar: row } = await accounts.avatar({ user_id: owner.id });
    if (!row) {
      // 与个人画像页共用默认头像。头像 URL 可直接用于 img.src，避免空头像产生 404。
      c.header("Cache-Control", "public, max-age=86400");
      return c.redirect("/avatars/default-circle.png", 302);
    }
    // 带 ?v= 的地址换头像后会变，可以放心缓存；未成年人的只让本人浏览器缓存
    return c.body(Buffer.from(row.base64, "base64"), 200, {
      "Content-Type": row.content_type,
      "Cache-Control":
        owner.ageBand === "adult" ? "public, max-age=86400" : "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    });
  });
}
