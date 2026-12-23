/**
 * 材料服务的进程入口（13 第 3 节）：上传、链接、解析和给 AI 的资料工具。只读写材料自己的表
 * （和事件发件箱、去重表）：认人和账号状态经内部接口问 core。数据库账号见 packages/db/src/roles.ts。
 */
import { serve } from "@hono/node-server";
import { createDb, type Db } from "@jiaoji/db";
import { AgeBand, IDENTITY_INTERNAL, MATERIAL_INTERNAL } from "@jiaoji/schema";
import {
  createConsumer,
  internalClient,
  internalHandler,
  requireInternalToken,
  runLoop,
} from "@jiaoji/service-kit";
import type { Redis } from "ioredis";
import { Redis as RedisClient } from "ioredis";
import { createApp } from "./app";
import { createMaterialModule, createMaterialRuntime } from "./materials";
import { createMaterialApi, eraseMaterials, type MaterialService } from "./materials/public";

export interface MaterialServiceOptions {
  db: Db;
  service: MaterialService;
  /** core 的内网地址 */
  coreUrl: string;
  /** identity 单独部署时的内网地址；不填就问 core */
  identityUrl?: string;
  token: string;
  fetch?: typeof fetch;
}

export function identityClient(
  options: Pick<MaterialServiceOptions, "coreUrl" | "identityUrl" | "token" | "fetch">,
) {
  const { coreUrl, identityUrl: url = coreUrl, token, fetch } = options;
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
  const internal = internalHandler(
    MATERIAL_INTERNAL,
    createMaterialApi(db, { service, identity }),
    token,
  );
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
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`缺少 ${name}`);
    return value;
  };
  const { db } = createDb(required("DATABASE_URL"));
  const core = {
    coreUrl: required("CORE_INTERNAL_URL"),
    identityUrl: env.IDENTITY_SERVICE_URL || undefined,
    token: requireInternalToken(env.INTERNAL_SERVICE_TOKEN),
  };
  const runtime = createMaterialRuntime(db, env, undefined, identityClient(core));
  const options: MaterialServiceOptions = { db, service: runtime.service, ...core };
  const app = createMaterialServiceApp(options);
  const port = Number(env.MATERIAL_PORT ?? 4004);
  serve({ fetch: app.fetch, port, hostname: env.API_HOST ?? "127.0.0.1" }, (info) => {
    console.info(`material 已启动：http://localhost:${info.port}`);
  });
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    const consumer = createMaterialEraser(
      options,
      runtime.storage,
      new RedisClient(required("REDIS_URL")),
    );
    await consumer.ensureGroup();
    runLoop("注销删除", () => consumer.poll(), 2_000);
  }
}

if (process.argv[1]?.endsWith("material-service.ts")) await main();
