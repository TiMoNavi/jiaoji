/** 广场用到的请求和图片处理。接口见 apps/api/src/events/README.md 的“广场”一节。 */
import type { UploadedImage } from "@jiaoji/schema";
import { ApiFailure } from "./api";

/** 和后端的限制保持一致（packages/schema/src/event-plaza.ts） */
export const POST_BODY_MAX = 2000;
export const COMMENT_BODY_MAX = 500;
export const POST_IMAGES_MAX = 4;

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
  const context = canvas.getContext("2d");
  if (!context) throw new Error("这个浏览器处理不了图片");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.84));
  if (!blob) throw new Error("处理图片失败");
  return { blob, width, height };
}

export async function uploadImage(
  eventId: string,
  image: { blob: Blob; width: number; height: number },
): Promise<UploadedImage> {
  let response: Response;
  try {
    response = await fetch(`/api/events/${eventId}/images?w=${image.width}&h=${image.height}`, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: image.blob,
      cache: "no-store",
    });
  } catch {
    throw new ApiFailure("network", "网络连接失败，请稍后再试");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiFailure(data?.error?.code ?? "internal", data?.error?.message ?? "上传失败");
  }
  return data as UploadedImage;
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
