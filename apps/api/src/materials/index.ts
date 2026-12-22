import { createIdentityReader } from "../account/public";
import { agentTool } from "../mcp/tool";
import type { AgentTool } from "../mcp/gateway";
import { AgeBand, MATERIAL_TOOLS } from "@jiaoji/schema";
import { createDb } from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import {
  materialDescribePhoto,
  materialFetchLink,
  materialList,
  materialRead,
  Uuid,
} from "@jiaoji/schema";
import { Queue, Worker } from "bullmq";
import Redis from "ioredis";
import { z } from "zod";
import { AppError } from "../app";
import type { ApiModule } from "../app";
import { LinkError } from "./fetch";
import {
  createMaterialStorage,
  MAX_FILE_BYTES,
  redactMaterial,
  sha256,
  supportsMaterialFile,
} from "./files";
import { createLinkReader } from "./links";
import { createDeepseekPhotoDescriber, createParser, createPhotoDescriber } from "./parser";
import { createMaterialService } from "./service";
import type { MaterialOwner, MaterialService } from "./service";

export const MATERIAL_QUEUE = "material.process";
export type MaterialAuthentication = (request: Request) => Promise<MaterialOwner | null>;
export { createMaterialService };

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

export function createMaterialRuntime(
  db: Db,
  env: NodeJS.ProcessEnv = process.env,
  githubIdentity?: (userId: string) => Promise<string | null>,
) {
  function required(name: string) {
    const value = env[name];
    if (!value) throw new Error(`材料模块缺少 ${name}`);
    return value;
  }
  const redactionKey = Buffer.from(required("MATERIAL_REDACTION_KEY"), "hex");
  if (redactionKey.length !== 32) throw new Error("MATERIAL_REDACTION_KEY 需要 64 个十六进制字符");
  const storage = createMaterialStorage({
    endpoint: required("S3_ENDPOINT"),
    uploadEndpoint: env.S3_UPLOAD_ENDPOINT,
    bucket: required("S3_BUCKET"),
    region: env.S3_REGION ?? "us-east-1",
    accessKeyId: required("S3_ACCESS_KEY_ID"),
    secretAccessKey: required("S3_SECRET_ACCESS_KEY"),
  });
  const parser = createParser(required("MATERIAL_PARSER_URL"), required("MATERIAL_PARSER_TOKEN"));
  // 有单独的视觉服务就用它；否则有 DEEPSEEK_API_KEY 时直接让 DeepSeek 读图；都没有就用占位说明
  const describePhoto =
    !env.MATERIAL_VISION_URL && env.DEEPSEEK_API_KEY
      ? createDeepseekPhotoDescriber(env.DEEPSEEK_API_KEY, env.DEEPSEEK_BASE_URL)
      : createPhotoDescriber(env.MATERIAL_VISION_URL, env.MATERIAL_VISION_TOKEN);
  const connection = materialConnection(required("REDIS_URL"));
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
  const service = createMaterialService({
    db,
    storage,
    parser,
    describePhoto,
    redactionKey,
    profileURL: env.MATERIAL_PROFILE_URL,
    githubIdentity,
    enqueue: (job) => queue.add("process", job, { deduplication: { id: job.id } }),
    readLink: createLinkReader({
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
    }),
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

export function createMaterialRuntimeFromEnv(env: NodeJS.ProcessEnv = process.env) {
  const { db, client } = createDb(env.DATABASE_URL);
  return { ...createMaterialRuntime(db, env), client };
}

const uploadInput = z.object({
  kind: z.enum(["file", "photo"]),
  title: z.string().trim().min(1).max(255),
  mime: z.string(),
  size_bytes: z.number().int().min(1).max(MAX_FILE_BYTES),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
});

const linkInput = z.object({ url: z.string().min(1).max(2048) });

function validated<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new AppError("validation_failed", "材料请求的格式无效");
  return result.data;
}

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

export function createMaterialModule(
  service: MaterialService,
  authenticate: MaterialAuthentication,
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
    api.delete("/materials/:id", async (c) => {
      await service.withdraw(await owner(c.req.raw), validated(Uuid, c.req.param("id")));
      return c.body(null, 204);
    });
  };
}

export function createMaterialTools(service: MaterialService) {
  return {
    "material.list": async (owner: MaterialOwner, raw: unknown) => {
      validated(materialList.input, raw);
      return materialList.output.parse({ items: await service.list(owner, true) });
    },
    "material.read": async (owner: MaterialOwner, raw: unknown) => {
      const { id, range } = validated(materialRead.input, raw);
      return materialRead.output.parse(await service.read(owner, id, range));
    },
    "material.fetch_link": async (owner: MaterialOwner, raw: unknown) => {
      const { url, purpose } = validated(materialFetchLink.input, raw);
      return materialFetchLink.output.parse(await service.fetchLink(owner, url, purpose));
    },
    "material.describe_photo": async (owner: MaterialOwner, raw: unknown) => {
      const { id } = validated(materialDescribePhoto.input, raw);
      const photo = await service.describe(owner, id);
      return materialDescribePhoto.output.parse({
        ...photo,
        caption: redactMaterial(photo.caption ?? ""),
        alt: redactMaterial(photo.alt ?? ""),
      });
    },
  };
}

/** 挂到工具网关上的材料工具。年龄段每次现查，账号状态变化立即生效。 */
export function createMaterialAgentTools(db: Db, service: MaterialService): AgentTool[] {
  const handlers = createMaterialTools(service);
  const identity = createIdentityReader(db);
  const ownerOf = async (userId: string): Promise<MaterialOwner> => {
    const ageBand = AgeBand.safeParse((await identity.card(userId))?.ageBand);
    return { userId, ageBand: ageBand.success ? ageBand.data : undefined };
  };
  return MATERIAL_TOOLS.flatMap((contract) => {
    const handler = handlers[contract.name as keyof typeof handlers];
    return handler
      ? [agentTool(contract, async ({ userId }, input) => handler(await ownerOf(userId), input))]
      : [];
  });
}
