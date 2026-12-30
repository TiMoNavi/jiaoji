import { POST_IMAGE_BYTES } from "@jiaoji/schema";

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
