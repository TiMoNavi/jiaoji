/**
 * 账号服务的进程入口（13 第 3 节）：登录、注册、会话、授权记录和名片。它只读写自己的表；
 * 注册时带的邀请码请 event 处理。别的服务经内部接口问它“这是谁”。
 */
import { createDb, type Db } from "@jiaoji/db";
import { IDENTITY_INTERNAL, SIGNUP_INTERNAL } from "@jiaoji/schema";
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
import { Redis } from "ioredis";
import { createIdentityApi, eraseIdentity, isDeleting } from "./account/public";
import { createApp, serveService, requiredEnv } from "@jiaoji/server";
import { createIdentityModuleFromEnv } from "./auth";

export interface IdentityServiceOptions {
  db: Db;
  /** 会话和登录接口；测试里可以换掉 Logto */
  identity: NonNullable<ReturnType<typeof createIdentityModuleFromEnv>>;
  signupUrl: string;
  /** IDENTITY_HASH_KEY：名单核验要用同一把密钥换摘要 */
  hashKey?: string;
  token: string;
  callers?: CallerHashes;
  fetch?: typeof fetch;
}

export function createIdentityServiceApp(options: IdentityServiceOptions) {
  const { db, identity, signupUrl: url, token, fetch } = options;
  const signups = internalClient("signup", SIGNUP_INTERNAL, { url, token, fetch });
  identity.onInvite((userId, code) => signups.join({ user_id: userId, code }));
  const { app } = createApp([identity.register]);
  const api = internalHandler(
    IDENTITY_INTERNAL,
    createIdentityApi(db, identity.authenticate, options.hashKey),
    internalGuard("identity", "api", options),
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
  const required = requiredEnv(env);
  const { db } = createDb(required("DATABASE_URL"));
  const identity = createIdentityModuleFromEnv(env, db);
  if (!identity) throw new Error("缺少 LOGTO_ISSUER");
  const app = createIdentityServiceApp({
    db,
    identity,
    signupUrl: required("SIGNUP_SERVICE_URL"),
    hashKey: env.IDENTITY_HASH_KEY,
    ...serviceAuth(env, "identity"),
  });
  const port = Number(env.IDENTITY_PORT ?? 4002);
  serveService({
    app,
    name: "identity",
    port,
    host: env.API_HOST,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
  });
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    const consumer = createIdentityEraser(db, new Redis(required("REDIS_URL")));
    await consumer.ensureGroup();
    onShutdown(runLoop("注销删除", () => consumer.poll(), 2_000));
  }
}

if (process.argv[1]?.endsWith("identity/src/main.ts")) await main();
