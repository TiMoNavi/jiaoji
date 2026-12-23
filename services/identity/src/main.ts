/**
 * 账号服务的进程入口（13 第 3 节）：登录、注册、会话、授权记录和名片。它只读写自己的表；
 * 注册时带的邀请码请 event 处理。别的服务经内部接口问它“这是谁”。
 */
import { serve } from "@hono/node-server";
import { createDb, type Db } from "@jiaoji/db";
import { EVENT_INTERNAL, IDENTITY_INTERNAL } from "@jiaoji/schema";
import {
  createConsumer,
  internalClient,
  internalHandler,
  requireInternalToken,
  runLoop,
} from "@jiaoji/service-kit";
import { Redis } from "ioredis";
import { createIdentityApi, eraseIdentity, isDeleting } from "./account/public";
import { createApp } from "@jiaoji/server";
import { createIdentityModuleFromEnv } from "./auth";

export interface IdentityServiceOptions {
  db: Db;
  /** 会话和登录接口；测试里可以换掉 Logto */
  identity: NonNullable<ReturnType<typeof createIdentityModuleFromEnv>>;
  /** core 的内网地址（event） */
  coreUrl: string;
  /** event 单独部署时的内网地址；不填就问 core */
  eventUrl?: string;
  token: string;
  fetch?: typeof fetch;
}

export function createIdentityServiceApp(options: IdentityServiceOptions) {
  const { db, identity, coreUrl, eventUrl: url = coreUrl, token, fetch } = options;
  const events = internalClient("event", EVENT_INTERNAL, { url, token, fetch });
  identity.onInvite((userId, code) => events.join({ user_id: userId, code }));
  const { app } = createApp([identity.register]);
  const api = internalHandler(
    IDENTITY_INTERNAL,
    createIdentityApi(db, identity.authenticate),
    token,
  );
  app.post("/internal/identity/:method", (c) => api(c.req.param("method"), c.req.raw));
  return app;
}

/** 注销删除里账号那一份，和 core 里同一个消费组名 */
export function createIdentityEraser(db: Db, redis: Redis) {
  return createConsumer({
    db,
    redis,
    name: "identity-erase",
    handlers: {
      "account.deletion_requested": async ({ payload }, tx) => {
        if (await isDeleting(tx, payload.user_id)) await eraseIdentity(tx, payload.user_id);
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
  const identity = createIdentityModuleFromEnv(env, db);
  if (!identity) throw new Error("缺少 LOGTO_ISSUER");
  const app = createIdentityServiceApp({
    db,
    identity,
    coreUrl: required("CORE_INTERNAL_URL"),
    eventUrl: env.EVENT_SERVICE_URL || undefined,
    token: requireInternalToken(env.INTERNAL_SERVICE_TOKEN),
  });
  const port = Number(env.IDENTITY_PORT ?? 4002);
  serve({ fetch: app.fetch, port, hostname: env.API_HOST ?? "127.0.0.1" }, (info) => {
    console.info(`identity 已启动：http://localhost:${info.port}`);
  });
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    const consumer = createIdentityEraser(db, new Redis(required("REDIS_URL")));
    await consumer.ensureGroup();
    runLoop("注销删除", () => consumer.poll(), 2_000);
  }
}

if (process.argv[1]?.endsWith("identity/src/main.ts")) await main();
