import { z } from "zod";
import { materialDescribePhoto } from "@jiaoji/schema";

const documents = z.object({
  pages: z.array(z.object({ page: z.number().int().positive(), text: z.string() })).max(500),
});

const images = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  face_count: z.number().int().nonnegative(),
  variants: z.array(z.object({ width: z.number().int().positive(), webp: z.string() })).length(3),
});

export function createParser(endpoint: string, token: string) {
  async function parse(path: string, bytes: Buffer, mime: string) {
    const response = await fetch(new URL(path, endpoint), {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": mime },
      body: new Uint8Array(bytes),
      signal: AbortSignal.timeout(120_000),
      redirect: "error",
    });
    if (!response.ok) throw new Error(`材料解析失败（HTTP ${response.status}）`);
    return response.json();
  }
  return {
    async document(bytes: Buffer, mime: string) {
      return documents.parse(await parse("/document", bytes, mime));
    },
    async image(bytes: Buffer, mime: string) {
      return images.parse(await parse("/image", bytes, mime));
    },
  };
}

export type MaterialParser = ReturnType<typeof createParser>;
type Photo = z.infer<typeof materialDescribePhoto.output>;
export type PhotoDescription = Omit<Photo, "id" | "face_count" | "others_in_frame">;
export type DescribePhoto = (webp: Buffer) => Promise<PhotoDescription>;

export function createPhotoDescriber(
  endpoint: string | undefined,
  token: string | undefined,
): DescribePhoto {
  if (!endpoint)
    return async () => ({
      caption: "用户上传的照片",
      alt: "用户上传的照片",
      suggested_blocks: ["gallery"],
      focus: "50% 50%",
      moderation: "pending",
    });
  return async (webp) => {
    const result = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "image/webp",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: new Uint8Array(webp),
      signal: AbortSignal.timeout(45_000),
      redirect: "error",
    });
    if (!result.ok) throw new Error("视觉或审核服务暂不可用");
    const parsed = materialDescribePhoto.output
      .omit({ id: true, face_count: true, others_in_frame: true })
      .parse(await result.json());
    return {
      caption: parsed.caption,
      alt: parsed.alt,
      suggested_blocks: parsed.suggested_blocks,
      focus: parsed.focus,
      moderation: parsed.moderation,
    };
  };
}
