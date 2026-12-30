import { Handle, Uuid } from "@jiaoji/schema";
import { request } from "./transport";
import { ApiFailure } from "./api";

export const visitorFallback = "/avatars/default-circle.png";
const paperImages = new Set([
  visitorFallback,
  "/avatars/default-rect.png",
  "/avatars/default-square.png",
  "/avatars/contact-hi.png",
]);
const anonymous = (): RequestInit => ({
  credentials: "omit",
  cache: "no-store",
  redirect: "error",
  referrerPolicy: "no-referrer",
  signal: AbortSignal.timeout(8_000),
});

// 分享首屏和下载都刻意以未登录身份读取，不能让浏览器自动带上本人的权限。
export async function fetchVisitorPage(handle: string, origin = ""): Promise<unknown> {
  if (!Handle.safeParse(handle).success) return null;
  try {
    const response = await request(origin + "/api/profiles/" + handle + "/page", anonymous());
    if ([401, 403, 404].includes(response.status)) return null;
    if (!response.ok) throw new Error();
    const data: unknown = await response.json();
    if (
      data &&
      typeof data === "object" &&
      "viewer" in data &&
      data.viewer === "anyone" &&
      "profile" in data
    )
      return data.profile;
    return null;
  } catch {
    throw new ApiFailure("unavailable", "公开主页暂时无法读取，请稍后重试");
  }
}

export function visitorPhoto(path: string) {
  const account = /^\/api\/avatars\/([a-z0-9-]+)\?v=([0-9]{1,16})$/.exec(path);
  if (account && Handle.safeParse(account[1]).success)
    return { handle: account[1], mediaId: undefined };
  const image = /^\/api\/profiles\/([a-z0-9-]+)\/media\/([a-f0-9-]+)$/.exec(path);
  if (image && Handle.safeParse(image[1]).success && Uuid.safeParse(image[2]).success)
    return { handle: image[1], mediaId: image[2] };
  return null;
}

export async function fetchVisitorImage(path: string) {
  if (!paperImages.has(path) && !visitorPhoto(path)) return null;
  try {
    const response = await request(path, anonymous());
    if (
      !response.ok ||
      !/^image\/(?:webp|png|jpeg)$/i.test(response.headers.get("content-type") ?? "")
    )
      return null;
    return await response.blob();
  } catch {
    return null;
  }
}

/** 在主页面核对本人头像。窗口只能收到重绘后的小图，不能收到地址或登录态。 */
export async function readWindowAvatar(path: string, signal: AbortSignal) {
  if (!path.startsWith("/api/avatars/") || !visitorPhoto(path))
    throw new Error("未能核对头像，请不带头像打开。");
  const response = await request(path, {
    mode: "same-origin",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    cache: "no-store",
  });
  const type = response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  if (!response.ok || !/^image\/(?:jpeg|png|webp)$/i.test(type))
    throw new Error("未能核对头像，请稍后重试。");
  const blob = await response.blob();
  if (blob.size > 1024 * 1024) throw new Error("头像过大，请不带头像打开。");
  return blob;
}
