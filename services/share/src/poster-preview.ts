import { POST_IMAGE_BYTES } from "@jiaoji/schema";
import { AppError, imageType } from "@jiaoji/server";

const sizes = {
  card: { edge: 480, maxBytes: 24_000 },
  screen: { edge: 1440, maxBytes: 112_000 },
};
export type PreviewSize = keyof typeof sizes;

function bounds(edge: number) {
  return { width: edge, height: edge, fit: "inside" as const, withoutEnlargement: true };
}

async function encodePreview(source: Uint8Array, size: PreviewSize) {
  const { default: sharp } = await import("sharp");
  const { edge, maxBytes } = sizes[size];
  // 只解码一次。需要进一步缩小时始终从未压缩的像素取样。
  const { data, info } = await sharp(source, { limitInputPixels: 32_000_000 })
    .autoOrient()
    .resize(bounds(edge))
    .raw()
    .timeout({ seconds: 2 })
    .toBuffer({ resolveWithObject: true });
  let side = Math.max(info.width, info.height);
  for (const quality of [82, 72, 60]) {
    const bytes = await sharp(data, { raw: info })
      .resize(bounds(side))
      .webp({ quality, effort: 2 })
      .timeout({ seconds: 1 })
      .toBuffer();
    if (bytes.length <= maxBytes) return { bytes, contentType: "image/webp" };
    side = Math.max(1, Math.floor(side * 0.9 * Math.sqrt(maxBytes / bytes.length)));
  }
  throw new Error("海报预览超过大小限制");
}

export async function posterPreview(source: Uint8Array, size: PreviewSize) {
  if (source.length > POST_IMAGE_BYTES || !imageType(source))
    throw new AppError("validation_failed", "背景图片无法读取，请换一张图");
  return encodePreview(source, size).catch(() => {
    throw new AppError("unavailable", "背景图预览暂不可用，请稍后重试");
  });
}
