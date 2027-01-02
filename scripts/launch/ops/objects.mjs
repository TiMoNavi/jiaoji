import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { attempt, loopback, requireThat, setting } from "./local.mjs";

const { S3Client, ListObjectsV2Command, GetObjectCommand, PutObjectCommand } = createRequire(
  new URL("../../../packages/server/package.json", import.meta.url),
)("@aws-sdk/client-s3");

export async function withBucket(name, work) {
  const bucket = setting(name);
  const endpoint = loopback(setting("S3_ENDPOINT"));
  requireThat(
    endpoint.pathname === "/" && /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket),
    "请核对私有桶名称和本机存储端口。",
  );
  const client = new S3Client({
    endpoint: endpoint.origin,
    region: process.env.S3_REGION ?? "us-east-1",
    credentials: {
      accessKeyId: setting("S3_ACCESS_KEY_ID"),
      secretAccessKey: setting("S3_SECRET_ACCESS_KEY"),
    },
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    maxAttempts: 2,
  });
  function send(Command, input) {
    return attempt("读写私有桶失败，请检查服务、空桶和读写权限。", () =>
      client.send(new Command({ Bucket: bucket, ...input }), {
        abortSignal: AbortSignal.timeout(60_000),
      }),
    );
  }
  try {
    return await work({ bucket, send });
  } finally {
    client.destroy();
  }
}

async function listing({ send }) {
  const keys = new Set();
  const tokens = new Set();
  let token;
  do {
    const page = await send(ListObjectsV2Command, { ContinuationToken: token });
    requireThat(
      typeof page.IsTruncated === "boolean" &&
        (page.KeyCount === undefined || page.KeyCount === (page.Contents?.length ?? 0)),
      "私有桶没有返回完整清单，请核对存储端口与服务。",
    );
    for (const { Key } of page.Contents ?? []) {
      requireThat(Key && !keys.has(Key), "私有桶清单重复，请检查存储服务。");
      keys.add(Key);
    }
    if (!page.IsTruncated) break;
    token = page.NextContinuationToken;
    requireThat(token && !tokens.has(token), "私有桶分页不完整，请检查存储服务。");
    tokens.add(token);
  } while (token);
  return [...keys].sort();
}

async function hashStream(stream, output) {
  const hash = createHash("sha256");
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    hash.update(chunk);
    if (output) await output.writeFile(chunk);
  }
  return { size, digest: hash.digest("hex") };
}

export async function hashFile(path) {
  requireThat((await lstat(path)).isFile(), "备份文件类型不符，请检查备份目录。");
  return hashStream(createReadStream(path));
}

function metadata(object) {
  const fields = [
    "ContentType",
    "ContentDisposition",
    "ContentEncoding",
    "ContentLanguage",
    "CacheControl",
  ];
  const result = { Metadata: { ...object.Metadata } };
  for (const field of fields) if (object[field] !== undefined) result[field] = object[field];
  return result;
}

async function readObject({ send }, key, path) {
  const file = path ? await open(path, "wx", 0o600) : null;
  try {
    const object = await send(GetObjectCommand, { Key: key });
    const content = await attempt("下载文件中断，请检查存储服务与磁盘。", () =>
      hashStream(object.Body, file),
    );
    requireThat(
      object.ContentLength === undefined || object.ContentLength === content.size,
      "私有文件大小不一致，请稍后重试。",
    );
    if (file) await file.sync();
    return { key, content, headers: metadata(object) };
  } finally {
    await file?.close();
  }
}

// 对象键只留在私有清单里。它可能含路径分隔符，不能拿来当本地文件名。
const localFile = (folder, index) => join(folder, "object-" + index);

export async function saveObjects(store, folder) {
  const objects = [];
  for (const key of await listing(store)) {
    const object = await readObject(store, key, localFile(folder, objects.length));
    objects.push(object);
  }
  return objects;
}

export async function verifyFiles(folder, objects) {
  for (const [index, object] of objects.entries()) {
    const content = await hashFile(localFile(folder, index));
    requireThat(isDeepStrictEqual(content, object.content), "备份文件损坏，请改用其他完整备份。");
  }
}

export async function verifyObjects(store, expected) {
  const keys = await listing(store);
  const names = expected.map((item) => item.key);
  requireThat(isDeepStrictEqual(keys, names), "私有桶清单不一致，请暂停上传、删除后再试。");
  for (const object of expected) {
    const actual = await readObject(store, object.key);
    requireThat(isDeepStrictEqual(actual, object), "私有文件内容或类型改变，请检查存储后重试。");
  }
}

export async function assertEmptyBucket(store, source) {
  requireThat(
    store.bucket !== source && store.bucket !== process.env.S3_BUCKET,
    "请使用独立的恢复桶。",
  );
  requireThat(!(await listing(store)).length, "恢复必须使用新空桶，请另建私有桶。");
}

export async function restoreObjects(store, folder, objects) {
  for (const [index, object] of objects.entries()) {
    const stream = createReadStream(localFile(folder, index));
    try {
      await store.send(PutObjectCommand, {
        ...object.headers,
        Key: object.key,
        Body: stream,
        ContentLength: object.content.size,
        IfNoneMatch: "*",
      });
    } finally {
      stream.destroy();
    }
  }
  await verifyObjects(store, objects);
}
