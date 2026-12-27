/** 广场用到的请求和图片处理。接口见 services/event/src/README.md 的“广场”一节。 */
import { api, ApiFailure } from "@jiaoji/api-client";
import { POST_IMAGE_BYTES, type EventPost } from "@jiaoji/schema";
export { uploadImage } from "@jiaoji/api-client";
export { POST_BODY_MAX, COMMENT_BODY_MAX, POST_IMAGES_MAX } from "@jiaoji/schema";

export type Filter = "all" | "announcement" | "mine";

export function postsPath(eventId: string, filter: Filter, cursor?: string) {
  const query = new URLSearchParams();
  if (filter === "mine") query.set("mine", "1");
  if (filter === "announcement") query.set("kind", "announcement");
  if (cursor) query.set("cursor", cursor);
  return "/events/" + eventId + "/posts" + (query.size ? "?" + query : "");
}

export function mergePosts(earlier: EventPost[], page: EventPost[]) {
  const unique = new Map([...earlier, ...page].map((post) => [post.id, post]));
  return [...unique.values()].sort((a, b) => Number(b.pinned) - Number(a.pinned));
}

export const removed = (error: unknown) =>
  error instanceof ApiFailure && ["unauthorized", "forbidden", "not_found"].includes(error.code);

export const uncertain = (error: unknown) =>
  error instanceof ApiFailure && ["network", "internal", "unavailable"].includes(error.code);

export async function plazaRequest<T>(
  path: string,
  method = "GET",
  body?: unknown,
  caller?: AbortSignal,
): Promise<T> {
  async function run() {
    const deadline = AbortSignal.timeout(15_000);
    const signal = caller ? AbortSignal.any([caller, deadline]) : deadline;
    const result = await api<T>(path, method, body, signal);
    if (result === null) throw new ApiFailure("internal", "没收到完整结果，请刷新确认。");
    return result;
  }
  try {
    return await run();
  } catch (failure) {
    if (method !== "GET" || caller?.aborted || !uncertain(failure)) throw failure;
    return run();
  }
}

const LONG_SIDE = 1600;

/**
 * 把图片缩到长边 1600 像素以内，存成 JPEG：手机拍的几 MB 原图缩完通常几百 KB，上传快、翻看也快。
 * 缩的过程里会丢掉拍摄位置等信息，这是想要的。
 */
export async function prepareImage(file: File) {
  if (!file.type.startsWith("image/")) throw new Error("请选图片文件");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("这张图片打不开，换一张试试");
  });
  const scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("这个浏览器处理不了图片");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
  } finally {
    bitmap.close();
  }
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.84));
  if (!blob) throw new Error("处理图片失败");
  if (blob.size > POST_IMAGE_BYTES) throw new Error("压缩后仍超过 1.5 MB，请换一张小一些的图片。");
  return { blob, width, height };
}

export const imageUrl = (eventId: string, imageId: string) =>
  `/api/events/${eventId}/images/${imageId}`;

/** “刚刚 / 5 分钟前 / 3 小时前 / 2 天前 / 12月3日” */
export function timeAgo(iso: string, now = Date.now()) {
  const seconds = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (seconds < 60) return "刚刚";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时前`;
  if (seconds < 7 * 86400) return `${Math.floor(seconds / 86400)} 天前`;
  const date = new Date(iso);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}
