/**
 * 材料服务的进程入口（13 第 3 节）：上传、链接、解析和给 AI 的资料工具。只读写材料自己的表
 * （和事件发件箱、去重表）：认人和账号状态经内部接口问 core。数据库账号见 packages/db/src/roles.ts。
 */
import { createDb, type Db } from "@jiaoji/db";
import { AgeBand, IDENTITY_INTERNAL, TOOL_INTERNAL, MATERIAL_INTERNAL } from "@jiaoji/schema";
import {
  createConsumer,
  internalClient,
  internalHandler,
  internalGuard,
  runLoop,
  onShutdown,
  serviceAuth,
  type CallerHashes,
} from "@jiaoji/service-kit";
import type { Redis } from "ioredis";
import { Redis as RedisClient } from "ioredis";
import { createApp, createToolApi, serveService, requiredEnv } from "@jiaoji/server";
import { createMaterialModule, createMaterialRuntime, createMaterialAgentTools } from "./index";
import { createMaterialApi, eraseMaterials, type MaterialService } from "./public";

export interface MaterialServiceOptions {
  db: Db;
  service: MaterialService;
  identityUrl: string;
  token: string;
  callers?: CallerHashes;
  fetch?: typeof fetch;
}

export function identityClient(
  options: Pick<MaterialServiceOptions, "identityUrl" | "token" | "fetch">,
) {
  const { identityUrl: url, token, fetch } = options;
  return internalClient("identity", IDENTITY_INTERNAL, { url, token, fetch });
}

export function createMaterialServiceApp(options: MaterialServiceOptions) {
  const { db, service, token } = options;
  const identity = identityClient(options);
  const authenticate = async (request: Request) => {
    const cookie = request.headers.get("Cookie") ?? "";
    const userId = cookie ? (await identity.authenticate({ cookie })).user_id : null;
    if (!userId) return null;
    const ageBand = AgeBand.safeParse((await identity.cards({ ids: [userId] })).cards[0]?.ageBand);
    return { userId, ageBand: ageBand.success ? ageBand.data : undefined };
  };
  const { app } = createApp([createMaterialModule(service, authenticate)]);
  const api = createMaterialApi(db, { service, identity });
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
  app.post("/internal/tools/:method", (c) => tools(c.req.param("method"), c.req.raw));
  app.post("/internal/material/:method", (c) => internal(c.req.param("method"), c.req.raw));
  return app;
}

/** 注销删除里材料那一份，和 core 里同一个消费组名 */
export function createMaterialEraser(
  options: MaterialServiceOptions,
  storage: { delete: (key: string) => Promise<unknown> },
  redis: Redis,
) {
  const identity = identityClient(options);
  return createConsumer({
    db: options.db,
    redis,
    name: "material-erase",
    handlers: {
      "account.deletion_requested": async ({ payload }, tx) => {
        const { deleting } = await identity.isDeleting({ user_id: payload.user_id });
        if (deleting) await eraseMaterials(tx, storage, payload.user_id);
      },
    },
  });
}

async function main(env = process.env) {
  const required = requiredEnv(env);
  const { db } = createDb(required("DATABASE_URL"));
  const connections = {
    identityUrl: required("IDENTITY_SERVICE_URL"),
    ...serviceAuth(env, "material"),
  };
  const runtime = createMaterialRuntime(db, env, undefined, identityClient(connections));
  const options: MaterialServiceOptions = { db, service: runtime.service, ...connections };
  const app = createMaterialServiceApp(options);
  const port = Number(env.MATERIAL_PORT ?? 4004);
  serveService({
    app,
    name: "material",
    port,
    host: env.API_HOST,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
  });
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    const consumer = createMaterialEraser(
      options,
      runtime.storage,
      new RedisClient(required("REDIS_URL")),
    );
    await consumer.ensureGroup();
    onShutdown(runLoop("注销删除", () => consumer.poll(), 2_000));
  }
}

if (process.argv[1]?.endsWith("material/src/main.ts")) await main();
