import type { PhotoPurpose } from "@jiaoji/schema";
import { AppError, imageType } from "@jiaoji/server";
import { z } from "zod";
import type { MaterialStorage } from "../files";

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
