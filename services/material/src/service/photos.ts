import type { MaterialRuntime } from "./runtime";
import type { DescribePhoto, MaterialParser } from "../parser";
import { sha256 } from "../files";
import type { Row } from "./types";
import type { Redactor } from "./processing-types";
import type { media } from "../db";
import { setStatus } from "./records";

async function saveVariants(
  runtime: MaterialRuntime,
  id: string,
  data: Awaited<ReturnType<MaterialParser["image"]>>,
  ownedObjects: string[],
) {
  const { storage } = runtime;

  return Promise.all(
    data.variants.map(async ({ width, webp }, seq) => {
      const bytes = Buffer.from(webp, "base64");
      const key = `media/${id}/${sha256(bytes).toString("hex")}/${seq}.webp`;
      await storage.write(key, bytes, "image/webp");
      ownedObjects.push(key);
      return { width, key };
    }),
  );
}

export async function parsePhoto(
  runtime: MaterialRuntime,
  row: Row,
  bytes: Buffer,
  mime: string,
  parser: MaterialParser,
  redactor: Redactor,
  describePhoto: DescribePhoto | undefined,
  ownedObjects: string[],
): Promise<typeof media.$inferInsert> {
  const id = row.id;
  const data = await parser.image(bytes, mime);
  await setStatus(runtime, row, "parsing");
  if (!describePhoto) throw new Error("视觉接口尚未配置");
  const variant = data.variants.at(-1);
  if (!variant) throw new Error("照片解析结果为空");
  const sample = Buffer.from(variant.webp, "base64");
  const description = await describePhoto(sample);
  const variants = await saveVariants(runtime, id, data, ownedObjects);
  return {
    materialId: id,
    width: data.width,
    height: data.height,
    faceCount: data.face_count,
    moderation: description.moderation,
    caption: redactor.text(description.caption).slice(0, 200),
    alt: redactor.text(description.alt).slice(0, 200),
    variants: {
      keys: variants.map(({ key }) => key),
      variants,
      description: {
        focus: redactor.text(description.focus),
        blocks: description.suggested_blocks.map((block) => redactor.text(block)),
      },
    },
  };
}
