import { createCipheriv, createHash, randomBytes } from "node:crypto";
import type { MaterialKind } from "@jiaoji/schema";
import type { z } from "zod";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import {
  AppError,
  redactionLabels as labels,
  redactMaterial,
  type RedactionKind,
} from "@jiaoji/server";

export { redactMaterial };

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_MATERIALS = 20;
export const DOCUMENT_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/html",
  "text/markdown",
  "text/plain",
];
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

export function supportsMaterialFile(kind: z.infer<typeof MaterialKind>, mime: string) {
  return (kind === "photo" ? PHOTO_TYPES : DOCUMENT_TYPES).includes(mime);
}

export function sha256(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest();
}

type StorageOptions = {
  endpoint: string;
  uploadEndpoint?: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};
function initializeStorage(config: StorageOptions) {
  const options = {
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    forcePathStyle: true,
    region: config.region,
    requestChecksumCalculation: "WHEN_REQUIRED" as const,
    responseChecksumValidation: "WHEN_REQUIRED" as const,
  };
  const client = new S3Client({ ...options, endpoint: config.endpoint });
  const browser = config.uploadEndpoint
    ? new S3Client({ ...options, endpoint: config.uploadEndpoint })
    : client;
  const object = (key: string) => ({ Bucket: config.bucket, Key: key });
  return { object, client, browser };
}
async function readObject(stream: AsyncIterable<Uint8Array>, max: number) {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of stream) {
    bytes += chunk.byteLength;
    if (bytes > max) throw new AppError("payload_too_large", "材料超过大小限制");
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks, bytes);
}
export function createMaterialStorage(config: StorageOptions) {
  const { object, client, browser } = initializeStorage(config);
  return {
    async signUpload(key: string, mime: string, size: number) {
      const { url, fields } = await createPresignedPost(browser, {
        ...object(key),
        Expires: 300,
        Fields: { "Content-Type": mime },
        Conditions: [
          ["content-length-range", size, size],
          ["eq", "$Content-Type", mime],
        ],
      });
      return { url, fields, expires_in: 300 };
    },
    async head(key: string) {
      const result = await client.send(new HeadObjectCommand(object(key)));
      return { size: result.ContentLength, mime: result.ContentType };
    },
    async read(key: string, max = MAX_FILE_BYTES) {
      const result = await client.send(new GetObjectCommand(object(key)));
      const stream = result.Body;
      if (!stream) throw new AppError("gone", "材料对象不存在");
      return readObject(stream as AsyncIterable<Uint8Array>, max);
    },
    async write(key: string, bytes: Uint8Array, mime: string) {
      await client.send(new PutObjectCommand({ ...object(key), Body: bytes, ContentType: mime }));
    },
    async delete(key: string) {
      await client.send(new DeleteObjectCommand(object(key)));
    },
  };
}

export type MaterialStorage = ReturnType<typeof createMaterialStorage>;

export function createMaterialRedactor(key: Buffer, materialId: string) {
  if (key.length !== 32) throw new Error("MATERIAL_REDACTION_KEY 必须为 32 字节");
  const entries = new Map<
    string,
    { kind: RedactionKind; placeholder: string; valueCiphertext: Uint8Array }
  >();
  const counts = new Map<RedactionKind, number>();
  return {
    text: (text: string) =>
      redactMaterial(text, (kind, value) => {
        const seen = entries.get(kind + value);
        if (seen) return seen.placeholder;
        const count = (counts.get(kind) ?? 0) + 1;
        counts.set(kind, count);
        const placeholder = `[${labels[kind]}${count}]`;
        const nonce = randomBytes(12);
        const cipher = createCipheriv("aes-256-gcm", key, nonce);
        cipher.setAAD(Buffer.from(`${materialId}:${placeholder}:${kind}`));
        const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
        const valueCiphertext = Buffer.concat([
          Buffer.from([1]),
          nonce,
          cipher.getAuthTag(),
          encrypted,
        ]);
        entries.set(kind + value, { kind, placeholder, valueCiphertext });
        return placeholder;
      }),
    entries: () => [...entries.values()],
  };
}
