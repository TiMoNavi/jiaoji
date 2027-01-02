/**
 * 对象存储：广场图片等“字节很大、不适合放数据库”的东西放这里。
 *
 * 只有三个动作（put / get / delete），业务代码不关心后面是谁：
 * - S3：生产和本地 Compose（SeaweedFS）用，和材料模块共用 `S3_*` 环境变量和同一个私有桶，按 key 前缀分开；
 * - 内存：测试和没有 Docker 的本机联调用，重启就没了。
 *
 * 读图一律经过 API（先过权限判定），不把桶地址或签名链接给浏览器，所以桶可以一直是私有的。
 */
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

export interface ObjectStore {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** 不存在返回 null */
  get(key: string): Promise<{ bytes: Uint8Array; contentType: string } | null>;
  /** 尽力删除：对象已经不在也不报错 */
  delete(keys: string[]): Promise<void>;
}

export function createMemoryObjectStore(): ObjectStore & { keys(): string[] } {
  const objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  return {
    async put(key, bytes, contentType) {
      objects.set(key, { bytes: new Uint8Array(bytes), contentType });
    },
    async get(key) {
      return objects.get(key) ?? null;
    },
    async delete(keys) {
      for (const key of keys) objects.delete(key);
    },
    keys: () => [...objects.keys()],
  };
}

export type S3StoreConfig = {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
};

/** 读对象时的上限，防止桶里被塞进大文件后一次读爆内存 */
const MAX_READ_BYTES = 8 * 1024 * 1024;

function createS3Client(config: S3StoreConfig) {
  return new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    // SeaweedFS、MinIO 这类自建服务用路径式寻址
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

async function readObject(s3: Pick<S3Client, "send">, config: S3StoreConfig, key: string) {
  try {
    const result = await s3.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
    if (!result.Body) return null;
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of result.Body as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > MAX_READ_BYTES) throw new Error("对象超过读取上限");
      chunks.push(Buffer.from(chunk));
    }
    return {
      bytes: new Uint8Array(Buffer.concat(chunks, size)),
      contentType: result.ContentType ?? "application/octet-stream",
    };
  } catch (error) {
    const name = (error as { name?: string }).name;
    if (name === "NoSuchKey" || name === "NotFound") return null;
    throw error;
  }
}

export function createS3ObjectStore(
  config: S3StoreConfig,
  client?: Pick<S3Client, "send">,
): ObjectStore {
  const s3 = client ?? createS3Client(config);
  return {
    async put(key, bytes, contentType) {
      await s3.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: key,
          Body: bytes,
          ContentType: contentType,
        }),
      );
    },
    get(key) {
      return readObject(s3, config, key);
    },
    async delete(keys) {
      // 一次最多删 1000 个
      for (let start = 0; start < keys.length; start += 1000) {
        await s3.send(
          new DeleteObjectsCommand({
            Bucket: config.bucket,
            Delete: {
              Objects: keys.slice(start, start + 1000).map((Key) => ({ Key })),
              Quiet: true,
            },
          }),
        );
      }
    },
  };
}

/** 环境里配了 S3 就用 S3，没配返回 undefined（调用方决定是退回内存还是关掉相关功能） */
export function createObjectStoreFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): ObjectStore | undefined {
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = env;
  if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) return undefined;
  return createS3ObjectStore({
    endpoint: S3_ENDPOINT,
    bucket: S3_BUCKET,
    region: env.S3_REGION ?? "us-east-1",
    accessKeyId: S3_ACCESS_KEY_ID,
    secretAccessKey: S3_SECRET_ACCESS_KEY,
  });
}
