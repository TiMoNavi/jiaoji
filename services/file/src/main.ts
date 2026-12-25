/**
 * 附件服务的进程入口（13 第 3 节）。只有内部接口：浏览器经板块所在的服务拿上传和下载地址，
 * 文件本身直传对象存储。只读写 file schema。
 */
import { createDb, type Db } from "@jiaoji/db";
import { createApp, requiredEnv, serveService } from "@jiaoji/server";
import { FILE_INTERNAL, IDENTITY_INTERNAL } from "@jiaoji/schema";
import {
  createConsumer,
  internalClient,
  internalGuard,
  internalHandler,
  onShutdown,
  runLoop,
  serviceAuth,
  type CallerHashes,
} from "@jiaoji/service-kit";
import { Redis } from "ioredis";
import { createFileApi, eraseFiles, type FileDeps } from "./public";
import { clamavScanner } from "./scan";
import { createS3FileStorage } from "./storage";

export interface FileServiceOptions extends FileDeps {
  db: Db;
  identityUrl: string;
  token: string;
  callers?: CallerHashes;
  fetch?: typeof fetch;
}

export function createFileServiceApp(options: FileServiceOptions) {
  const { app } = createApp([]);
  const api = internalHandler(
    FILE_INTERNAL,
    createFileApi(options.db, options),
    internalGuard("file", "api", options),
  );
  app.post("/internal/file/:method", (c) => api(c.req.param("method"), c.req.raw));
  return app;
}

export function createFileEraser(options: FileServiceOptions, redis: Redis) {
  const { identityUrl: url, token, fetch, db, storage } = options;
  const identity = internalClient("identity", IDENTITY_INTERNAL, { url, token, fetch });
  return createConsumer({
    db,
    redis,
    name: "file-erase",
    handlers: {
      "account.deletion_requested": async ({ payload }, tx) => {
        const { deleting } = await identity.isDeleting({ user_id: payload.user_id });
        if (deleting) await eraseFiles(tx, storage, payload.user_id);
      },
    },
  });
}

async function main(env = process.env) {
  const required = requiredEnv(env);
  const options: FileServiceOptions = {
    db: createDb(required("DATABASE_URL")).db,
    identityUrl: required("IDENTITY_SERVICE_URL"),
    storage: createS3FileStorage({
      endpoint: required("S3_ENDPOINT"),
      uploadEndpoint: env.S3_UPLOAD_ENDPOINT,
      bucket: required("S3_BUCKET"),
      region: env.S3_REGION ?? "us-east-1",
      accessKeyId: required("S3_ACCESS_KEY_ID"),
      secretAccessKey: required("S3_SECRET_ACCESS_KEY"),
    }),
    // 扫描服务连不上时传完的文件停在待扫描，别人下不到
    scan: clamavScanner(required("CLAMAV_HOST"), Number(env.CLAMAV_PORT ?? 3310)),
    ...serviceAuth(env, "file"),
  };
  serveService({
    app: createFileServiceApp(options),
    name: "file",
    port: Number(env.FILE_PORT ?? 4011),
    host: env.API_HOST,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
  });
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    const consumer = createFileEraser(options, new Redis(required("REDIS_URL")));
    await consumer.ensureGroup();
    onShutdown(runLoop("注销删除", () => consumer.poll(), 2_000));
  }
}

if (process.argv[1]?.endsWith("file/src/main.ts")) await main();
