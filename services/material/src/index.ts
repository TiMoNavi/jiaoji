import { agentTool, httpGuards, requiredEnv, uuidParam, type AgentTool } from "@jiaoji/server";
import { MATERIAL_TOOLS, MaterialToolName } from "@jiaoji/schema";
import type { InternalApi, MATERIAL_INTERNAL } from "@jiaoji/schema";

import type { Db } from "@jiaoji/db";
import { Uuid } from "@jiaoji/schema";
import { Queue, Worker } from "bullmq";
import Redis from "ioredis";
import { z } from "zod";
import { AppError } from "@jiaoji/server";
import type { ApiModule } from "@jiaoji/server";
import { LinkError } from "./fetch";
import { createMaterialStorage, MAX_FILE_BYTES, sha256, supportsMaterialFile } from "./files";
import { createLinkReader } from "./links";
import { createDeepseekPhotoDescriber, createParser, createPhotoDescriber } from "./parser";
import { createMaterialService } from "./service";
import { list } from "./service/read";
import type { MaterialIdentity, MaterialOwner, MaterialService } from "./service";
import { validated } from "./tools";

export const MATERIAL_QUEUE = "material.process";
export type MaterialAuthentication = (request: Request) => Promise<MaterialOwner | null>;
export { createMaterialService };
export { createMaterialTools } from "./tools";

export function materialConnection(url: string) {
  const address = new URL(url);
  if (!["redis:", "rediss:"].includes(address.protocol)) throw new Error("REDIS_URL 协议无效");
  return {
    host: address.hostname,
    port: Number(address.port || 6379),
    username: decodeURIComponent(address.username) || undefined,
    password: decodeURIComponent(address.password) || undefined,
    db: Number(address.pathname.replace(/^\//u, "") || 0),
    ...(address.protocol === "rediss:" ? { tls: {} } : {}),
  };
}

/** 两类上传共用私有桶配置，各自保留不同的签名有效期和大小限制。 */
export function uploadStorageConfig(env: NodeJS.ProcessEnv) {
  const required = requiredEnv(env);
  return {
    endpoint: required("S3_ENDPOINT"),
    uploadEndpoint: env.S3_UPLOAD_ENDPOINT,
    bucket: required("S3_BUCKET"),
    region: env.S3_REGION ?? "us-east-1",
    accessKeyId: required("S3_ACCESS_KEY_ID"),
    secretAccessKey: required("S3_SECRET_ACCESS_KEY"),
  };
}

function storageAndParser(env: NodeJS.ProcessEnv) {
  const required = requiredEnv(env);
  const redactionKey = Buffer.from(required("MATERIAL_REDACTION_KEY"), "hex");
  if (redactionKey.length !== 32) throw new Error("MATERIAL_REDACTION_KEY 需要 64 个十六进制字符");
  const storage = createMaterialStorage(uploadStorageConfig(env));
  const parser = createParser(required("MATERIAL_PARSER_URL"), required("MATERIAL_PARSER_TOKEN"));
  // 有单独的视觉服务就用它；否则有 DEEPSEEK_API_KEY 时直接让 DeepSeek 读图；都没有就用占位说明
  const describePhoto =
    !env.MATERIAL_VISION_URL && env.DEEPSEEK_API_KEY
      ? createDeepseekPhotoDescriber(env.DEEPSEEK_API_KEY, env.DEEPSEEK_BASE_URL)
      : createPhotoDescriber(env.MATERIAL_VISION_URL, env.MATERIAL_VISION_TOKEN);
  const connection = materialConnection(required("REDIS_URL"));
  return { redactionKey, storage, parser, describePhoto, connection };
}
function createProcessingQueue(connection: ReturnType<typeof materialConnection>) {
  const redis = new Redis({ ...connection, maxRetriesPerRequest: 1, enableOfflineQueue: false });
  redis.on("error", () => console.warn("材料队列 Redis 暂不可用"));
  const queue = new Queue<{ id: string }>(MATERIAL_QUEUE, {
    connection: redis,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 65_000 },
      removeOnComplete: true,
      removeOnFail: { age: 24 * 60 * 60, count: 500 },
    },
  });
  queue.on("error", () => console.warn("材料队列暂不可用"));
  return { redis, queue };
}
function linkReader(
  env: NodeJS.ProcessEnv,
  parser: ReturnType<typeof createParser>,
  storage: ReturnType<typeof createMaterialStorage>,
) {
  return createLinkReader({
    githubToken: env.GITHUB_API_TOKEN,
    async storeCover(bytes, type) {
      const mediaType = await parser.image(bytes, type);
      const result = mediaType.variants[0];
      if (!result) throw new Error("封面缩略图不存在");
      const thumbnail = Buffer.from(result.webp, "base64");
      const key = `link-covers/${sha256(thumbnail).toString("hex")}.webp`;
      await storage.write(key, thumbnail, "image/webp");
      return key;
    },
  });
}
export function createMaterialRuntime(
  db: Db,
  env: NodeJS.ProcessEnv,
  githubIdentity: ((userId: string) => Promise<string | null>) | undefined,
  identity: MaterialIdentity,
) {
  const { redactionKey, storage, parser, describePhoto, connection } = storageAndParser(env);
  const { redis, queue } = createProcessingQueue(connection);
  const service = createMaterialService({
    db,
    storage,
    parser,
    describePhoto,
    reviewPhoto: env.MATERIAL_VISION_URL ? describePhoto : undefined,
    redactionKey,
    profileURL: env.MATERIAL_PROFILE_URL,
    githubIdentity,
    identity,
    enqueue: (job) => queue.add("process", job, { deduplication: { id: job.id } }),
    readLink: linkReader(env, parser, storage),
  });
  // The API enqueues completed uploads. Keep a real consumer beside the queue
  // so uploaded materials progress through scanning/parsing to ready/failed.
  const worker = new Worker<{ id: string }>(
    MATERIAL_QUEUE,
    async (job) => service.process(job.data),
    { connection, concurrency: 2, maxStalledCount: 2 },
  );
  worker.on("error", () => console.warn("材料解析 Worker 暂不可用"));
  worker.on("failed", (job, error) => console.warn("材料解析失败", job?.data.id, error.message));
  return { service, queue, worker, redis, connection, storage };
}

const uploadInput = z.object({
  kind: z.enum(["file", "photo"]),
  title: z.string().trim().min(1).max(255),
  mime: z.string(),
  size_bytes: z.number().int().min(1).max(MAX_FILE_BYTES),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
});

const linkInput = z.object({ url: z.string().min(1).max(2048) });

async function readJson(request: Request) {
  if (!request.body) throw new AppError("bad_request", "请求体为空");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8192) throw new AppError("payload_too_large", "材料请求体超过大小限制");
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("bad_request", "请求体必须是 JSON");
  } finally {
    await reader.cancel();
  }
}

function registerMaterialLinks(
  api: Parameters<ApiModule>[0],
  service: MaterialService,
  owner: (request: Request) => Promise<MaterialOwner>,
) {
  api.post("/materials/links", async (c) => {
    const account = await owner(c.req.raw);
    const { url } = validated(linkInput, await readJson(c.req.raw));
    try {
      return c.json(await service.submitLink(account, url), 202);
    } catch (error) {
      if (error instanceof LinkError) throw new AppError("validation_failed", error.message);
      throw error;
    }
  });
  api.post("/materials/:id/verify", async (c) =>
    c.json(await service.verifyLink(await owner(c.req.raw), validated(Uuid, c.req.param("id")))),
  );
}

async function noReviewBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return;
  try {
    if (!(await reader.read()).done)
      throw new AppError("bad_request", "审核只需要照片编号，请勿提交文件或审核结论");
  } finally {
    await reader.cancel();
  }
}

function registerReview(
  api: Parameters<ApiModule>[0],
  service: MaterialService,
  authenticate: MaterialAuthentication,
  origin: string,
) {
  const viewer = async (request: Request) => (await authenticate(request))?.userId ?? null;
  api.post("/materials/:id/review", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const { writer } = httpGuards(viewer, origin || new URL(c.req.url).origin, { sameHost: true });
    const userId = await writer(c);
    await noReviewBody(c.req.raw);
    const id = uuidParam(c, "id", "未找到照片").toLowerCase();
    return c.json(await service.reviewPhoto({ userId }, id));
  });
}

/** 本机手填画像也要读取本人照片。没有解析器时不挂上传、审核和撤回。 */
export function createMaterialLibrary(db: Db, authenticate: MaterialAuthentication) {
  return createMaterialModule({ list: list.bind(null, { db }) }, authenticate);
}

export function createMaterialModule(
  service: MaterialService | Pick<MaterialService, "list">,
  authenticate: MaterialAuthentication,
  origin = "",
): ApiModule {
  async function owner(request: Request) {
    const account = await authenticate(request);
    if (!account) throw new AppError("unauthorized", "请先登录");
    return account;
  }
  return (api) => {
    api.get("/materials", async (c) =>
      c.json({ items: await service.list(await owner(c.req.raw)) }),
    );
    if (!("createUpload" in service)) return;
    api.post("/materials/uploads", async (c) => {
      const account = await owner(c.req.raw);
      const input = validated(uploadInput, await readJson(c.req.raw));
      if (!supportsMaterialFile(input.kind, input.mime))
        throw new AppError("validation_failed", "文件类型不受支持");
      return c.json(await service.createUpload(account, input), 201);
    });
    api.post("/materials/:id/complete", async (c) =>
      c.json(
        await service.completeUpload(await owner(c.req.raw), validated(Uuid, c.req.param("id"))),
        202,
      ),
    );
    registerMaterialLinks(api, service, owner);
    registerReview(api, service, authenticate, origin);
    api.delete("/materials/:id", async (c) => {
      await service.withdraw(await owner(c.req.raw), validated(Uuid, c.req.param("id")));
      return c.body(null, 204);
    });
  };
}

/** 挂到工具网关上的材料工具。实现可能在本进程，也可能在材料服务里 */
export function createMaterialAgentTools(
  api: Pick<InternalApi<typeof MATERIAL_INTERNAL>, "tool">,
): AgentTool[] {
  return MATERIAL_TOOLS.flatMap((contract) => {
    const name = MaterialToolName.safeParse(contract.name);
    return name.success
      ? [
          agentTool(contract, async ({ userId }, input) => {
            const result = await api.tool({ user_id: userId, name: name.data, input });
            return result.output;
          }),
        ]
      : [];
  });
}
