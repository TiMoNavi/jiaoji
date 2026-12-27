import type { PhotoPurpose } from "@jiaoji/schema";
import { AppError, imageType } from "@jiaoji/server";
import { z } from "zod";
import { MAX_FILE_BYTES, sha256, type MaterialStorage } from "../files";

const processed = z.object({
  variants: z
    .array(z.object({ width: z.number().int().positive(), key: z.string() }))
    .min(1)
    .max(3),
});

export async function readPhotoVariant(
  storage: MaterialStorage,
  id: string,
  metadata: unknown,
  purpose?: PhotoPurpose,
) {
  const parsed = processed.safeParse(metadata);
  if (!parsed.success) throw new AppError("conflict", "照片处理结果不完整，请重新上传");
  const large = purpose !== undefined && purpose !== "avatar";
  const limit = large ? 1024 * 1024 : 256 * 1024;
  const variants = parsed.data.variants.toSorted((a, b) =>
    large ? b.width - a.width : a.width - b.width,
  );
  for (const { key } of variants) {
    if (!key.startsWith(`media/${id}/`) || !key.endsWith(".webp") || key.includes(".."))
      throw new AppError("not_found", "未找到照片");
    try {
      const bytes = await storage.read(key, limit);
      if (bytes.byteLength > limit) continue;
      if (imageType(bytes) !== "image/webp")
        throw new AppError("conflict", "照片处理结果无效，请重新上传");
      return bytes;
    } catch (error) {
      if (!(error instanceof AppError))
        throw new AppError("unavailable", "暂时无法读取照片，请稍后重试");
      if (error.code !== "payload_too_large") throw error;
    }
  }
  throw new AppError("payload_too_large", "处理后的照片仍过大，请换一张照片");
}

async function loadSample(storage: MaterialStorage, key: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new AppError("unavailable", "暂时无法读取照片，请稍后重试")),
      15_000,
    );
  });
  try {
    return await Promise.race([storage.read(key, MAX_FILE_BYTES), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** 复核使用首次提交的同一份处理图，不重读原件或另选较小的图。 */
export async function reviewSample(storage: MaterialStorage, id: string, metadata: unknown) {
  const parsed = processed.safeParse(metadata);
  if (!parsed.success) throw new AppError("conflict", "照片处理结果不完整，请重新上传");
  const { variants } = parsed.data;
  const index = variants.length - 1;
  const key = variants[index]!.key;
  if (!key.startsWith(`media/${id}/`) || key.includes("..") || !key.endsWith(".webp"))
    throw new AppError("not_found", "未找到处理后的照片");
  const bytes = await loadSample(storage, key);
  const expected = `media/${id}/${sha256(bytes).toString("hex")}/${index}.webp`;
  if (key !== expected || imageType(bytes) !== "image/webp") {
    throw new AppError("conflict", "处理后的照片已变化，请重新上传");
  }
  return bytes;
}
