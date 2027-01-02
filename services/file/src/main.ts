/** 文件进程同时装配附件和材料，两个模块沿用各自的公开接口、表和授权。 */
import { createDb, type Db } from "@jiaoji/db";
import {
  createMaterialAgentTools,
  createMaterialModule,
  createMaterialRuntime,
  uploadStorageConfig,
} from "@jiaoji/material";
import { createMaterialApi, eraseMaterials, type MaterialService } from "@jiaoji/material/public";
import { FILE_INTERNAL, IDENTITY_INTERNAL, MATERIAL_INTERNAL, TOOL_INTERNAL } from "@jiaoji/schema";
import { createApp, createToolApi, remoteSession, requiredEnv, serveService } from "@jiaoji/server";
import {
  createConsumer,
  internalClient,
  internalGuard,
  internalHandler,
  onShutdown,
  runLoop,
  serviceAuth,
  type EventTx,
  type ServiceAuth,
} from "@jiaoji/service-kit";
import { Redis } from "ioredis";
import { createFileApi, eraseFiles, type FileDeps } from "./public";
import { clamavScanner } from "./scan";
import { createS3FileStorage } from "./storage";

export interface FileServiceOptions extends FileDeps, ServiceAuth {
  db: Db;
  identityUrl: string;
  fetch?: typeof fetch;
  origin?: string;
  /** 单机测试可单装附件。生产入口始终同时提供材料。 */
  materials?: MaterialService;
}

export function identityClient(
  options: Pick<FileServiceOptions, "identityUrl" | "token" | "fetch">,
) {
  const { identityUrl: url, token, fetch } = options;
  return internalClient("identity", IDENTITY_INTERNAL, { url, token, fetch });
}

export function createFileServiceApp(options: FileServiceOptions) {
  const { db, materials, origin } = options;
  const viewer = remoteSession(identityClient(options));
  const authenticate = async (request: Request) => {
    const userId = await viewer(request);
    return userId ? { userId } : null;
  };
  const { app } = createApp(
    materials ? [createMaterialModule(materials, authenticate, origin)] : [],
  );
  const files = internalHandler(
    FILE_INTERNAL,
    createFileApi(db, options),
    internalGuard("file", "api", options),
  );
  app.post("/internal/file/:method", (c) => files(c.req.param("method"), c.req.raw));
  if (materials) {
    const api = createMaterialApi(db, { service: materials });
    const internal = internalHandler(
      MATERIAL_INTERNAL,
      api,
      internalGuard("material", "api", options),
    );
    const tools = internalHandler(
      TOOL_INTERNAL,
      createToolApi(createMaterialAgentTools(api)),
      internalGuard("material", "tools", options),
    );
    app.post("/internal/material/:method", (c) => internal(c.req.param("method"), c.req.raw));
    app.post("/internal/tools/:method", (c) => tools(c.req.param("method"), c.req.raw));
  }
  return app;
}

/** 消费组和去重标识保持独立，升级时可分别续跑未完成的注销任务。 */
export function fileErasers(
  options: FileServiceOptions,
  materialStorage: Parameters<typeof eraseMaterials>[1],
  redis: Redis,
) {
  const identity = identityClient(options);
  const consumer = (name: string, erase: (tx: EventTx, userId: string) => Promise<void>) =>
    createConsumer({
      db: options.db,
      redis,
      name,
      handlers: {
        "account.deletion_requested": async ({ payload }, tx) => {
          const { deleting } = await identity.isDeleting({ user_id: payload.user_id });
          if (deleting) await erase(tx, payload.user_id);
        },
      },
    });
  return [
    consumer("file-erase", (tx, userId) => eraseFiles(tx, options.storage, userId)),
    consumer("material-erase", (tx, userId) => eraseMaterials(tx, materialStorage, userId)),
  ];
}

async function main(env = process.env) {
  const required = requiredEnv(env);
  const { db, client } = createDb(required("DATABASE_URL"));
  const connection = { identityUrl: required("IDENTITY_SERVICE_URL"), ...serviceAuth(env, "file") };
  const runtime = createMaterialRuntime(db, env, undefined, identityClient(connection));
  const options: FileServiceOptions = {
    ...connection,
    db,
    origin: env.AUTH_PUBLIC_ORIGIN ? new URL(env.AUTH_PUBLIC_ORIGIN).origin : undefined,
    materials: runtime.service,
    storage: createS3FileStorage(uploadStorageConfig(env)),
    scan: clamavScanner(required("CLAMAV_HOST"), Number(env.CLAMAV_PORT ?? 3310)),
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
    const redis = new Redis(required("REDIS_URL"));
    for (const consumer of fileErasers(options, runtime.storage, redis)) {
      await consumer.ensureGroup();
      onShutdown(runLoop("注销删除", () => consumer.poll(), 2_000));
    }
    onShutdown(() => redis.disconnect());
  }
  onShutdown(() => runtime.worker.close());
  onShutdown(() => runtime.queue.close());
  onShutdown(() => runtime.redis.disconnect());
  onShutdown(() => client.end({ timeout: 1 }));
}

if (process.argv[1]?.endsWith("file/src/main.ts")) await main();
