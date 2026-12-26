/** 附件的对象存储：浏览器直传和直下都用短时签名地址，桶保持私有。和其他模块按 key 前缀分开。 */
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const UPLOAD_SECONDS = 600;
const DOWNLOAD_SECONDS = 180;

export interface FileStorage {
  signUpload(key: string, size: number): Promise<{ url: string; fields: Record<string, string> }>;
  /** 没传上来返回 null */
  size(key: string): Promise<number | null>;
  read(key: string): Promise<Buffer>;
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

export function createS3FileStorage(config: S3Config): FileStorage {
  const { inside, outside, at } = storageClients(config);
  return {
    async signUpload(key, size) {
      const { url, fields } = await createPresignedPost(outside, {
        ...at(key),
        Conditions: [["content-length-range", size, size]],
        Expires: UPLOAD_SECONDS,
      });
      return { url, fields };
    },
    async size(key) {
      try {
        return (await inside.send(new HeadObjectCommand(at(key)))).ContentLength ?? null;
      } catch (error) {
        const name = (error as { name?: string }).name;
        if (name === "NotFound" || name === "NoSuchKey") return null;
        throw error;
      }
    },
    async read(key) {
      const result = await inside.send(new GetObjectCommand(at(key)));
      return Buffer.from(await result.Body!.transformToByteArray());
    },
    signDownload: (key, filename) =>
      getSignedUrl(
        outside,
        new GetObjectCommand({
          ...at(key),
          ResponseContentType: "application/octet-stream",
          ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
        }),
        { expiresIn: DOWNLOAD_SECONDS },
      ),
    async delete(key) {
      await inside.send(new DeleteObjectCommand(at(key)));
    },
  };
}
