/** 附件的对象存储：浏览器直传和直下都用短时签名地址，桶保持私有。和其他模块按 key 前缀分开。 */
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { AppError } from "@jiaoji/server";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const UPLOAD_SECONDS = 600;
const DOWNLOAD_SECONDS = 180;

export interface FileStorage {
  signUpload(
    key: string,
    size: number,
    deadline?: Date | null,
  ): Promise<{ url: string; fields: Record<string, string> }>;
  /** 没传上来返回 null */
  size(key: string): Promise<number | null>;
  read(key: string): Promise<Buffer>;
  /** 将检查通过的字节写入只由服务端持有的新位置。 */
  saveVerified(key: string, bytes: Buffer): Promise<void>;
  /** 只以下载方式给，文件名用上传时的 */
  signDownload(key: string, filename: string): Promise<string>;
  delete(key: string): Promise<void>;
}

export interface S3Config {
  endpoint: string;
  /** 浏览器访问桶用的地址；不填同 endpoint */
  uploadEndpoint?: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function storageClients(config: S3Config) {
  const options = {
    region: config.region,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED" as const,
    responseChecksumValidation: "WHEN_REQUIRED" as const,
  };
  const inside = new S3Client({ ...options, endpoint: config.endpoint });
  const outside = config.uploadEndpoint
    ? new S3Client({ ...options, endpoint: config.uploadEndpoint })
    : inside;
  const at = (Key: string) => ({ Bucket: config.bucket, Key });
  return { inside, outside, at };
}

type Clients = ReturnType<typeof storageClients>;

function addresses(
  { inside, outside, at }: Clients,
  endpoint: string,
): Pick<FileStorage, "signUpload" | "signDownload"> {
  return {
    async signUpload(key, size, deadline) {
      const remaining = deadline
        ? Math.max(1, Math.floor((deadline.getTime() - Date.now()) / 1000))
        : UPLOAD_SECONDS;
      const { url, fields } = await createPresignedPost(outside, {
        ...at(key),
        Conditions: [["content-length-range", size, size]],
        Expires: Math.min(remaining, UPLOAD_SECONDS),
      });
      return { url, fields };
    },
    async signDownload(key, filename) {
      const url = await getSignedUrl(
        inside,
        new GetObjectCommand({
          ...at(key),
          ResponseContentType: "application/octet-stream",
          ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
        }),
        { expiresIn: DOWNLOAD_SECONDS },
      );
      if (new URL(url).origin !== new URL(endpoint).origin)
        throw new AppError("unavailable", "文件地址暂时不可用，请稍后再试");
      return url;
    },
  };
}

export function createS3FileStorage(config: S3Config): FileStorage {
  const clients = storageClients(config);
  const { inside, at } = clients;
  return {
    ...addresses(clients, config.endpoint),
    async size(key) {
      try {
        return (
          (
            await inside.send(new HeadObjectCommand(at(key)), {
              abortSignal: AbortSignal.timeout(5000),
            })
          ).ContentLength ?? null
        );
      } catch (error) {
        const name = (error as { name?: string }).name;
        if (name === "NotFound" || name === "NoSuchKey") return null;
        throw error;
      }
    },
    async read(key) {
      const result = await inside.send(new GetObjectCommand(at(key)), {
        abortSignal: AbortSignal.timeout(15_000),
      });
      return Buffer.from(await result.Body!.transformToByteArray());
    },
    async saveVerified(key, bytes) {
      await inside.send(
        new PutObjectCommand({ ...at(key), Body: bytes, ContentType: "application/octet-stream" }),
        { abortSignal: AbortSignal.timeout(15_000) },
      );
    },
    async delete(key) {
      await inside.send(new DeleteObjectCommand(at(key)), {
        abortSignal: AbortSignal.timeout(5000),
      });
    },
  };
}
