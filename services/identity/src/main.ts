/** 账号进程只负责装配。两个模块各管自己的表和公开函数。 */
import { createDb, type Db } from "@jiaoji/db";
import { createOnboardingModule } from "@jiaoji/onboarding";
import { createOnboardingApi, eraseOnboarding } from "@jiaoji/onboarding/public";
import { IDENTITY_INTERNAL, ONBOARDING_INTERNAL } from "@jiaoji/schema";
import {
  createConsumer,
  internalHandler,
  internalGuard,
  runLoop,
  onShutdown,
  serviceAuth,
  type ServiceAuth,
} from "@jiaoji/service-kit";
import { Redis } from "ioredis";
import { createIdentityApi, eraseIdentity, isDeleting } from "./account/public";
import { createApp, serveService, requiredEnv } from "@jiaoji/server";
import { createIdentityModuleFromEnv } from "./auth";

export interface IdentityServiceOptions extends ServiceAuth {
  db: Db;
  identity: NonNullable<ReturnType<typeof createIdentityModuleFromEnv>>;
  hashKey?: string;
  clock?: () => Date;
}

export function createIdentityServiceApp(options: IdentityServiceOptions) {
  const { db, identity, clock } = options;
  const onboarding = createOnboardingModule(db, identity.authenticate, identity.origin, clock);
  const { app } = createApp([identity.register, onboarding.register]);
  const accountApi = internalHandler(
    IDENTITY_INTERNAL,
    createIdentityApi(db, identity.authenticate, options.hashKey),
    internalGuard("identity", "api", options),
  );
  const onboardingApi = internalHandler(
    ONBOARDING_INTERNAL,
    createOnboardingApi(db, clock),
    internalGuard("onboarding", "api", options),
  );
  app.post("/internal/identity/:method", (c) => accountApi(c.req.param("method"), c.req.raw));
  app.post("/internal/onboarding/:method", (c) => onboardingApi(c.req.param("method"), c.req.raw));
  return app;
}

// 保留已有的消费组和去重记录。升级时不会跳过先前尚未处理的资料清除请求。
export function accountErasers(db: Db, redis: Redis) {
  return [
    { name: "identity-erase", erase: eraseIdentity },
    { name: "onboarding-erase", erase: eraseOnboarding },
  ].map(({ name, erase }) =>
    createConsumer({
      db,
      redis,
      name,
      handlers: {
        "account.deletion_requested": async ({ payload }, tx) => {
          if (await isDeleting(tx, payload.user_id)) await erase(tx, payload.user_id);
        },
      },
    }),
  );
}

async function main(env = process.env) {
  const required = requiredEnv(env);
  const { db } = createDb(required("DATABASE_URL"));
  const identity = createIdentityModuleFromEnv(env, db);
  if (!identity) throw new Error("缺少 LOGTO_ISSUER");
  const app = createIdentityServiceApp({
    db,
    identity,
    hashKey: env.IDENTITY_HASH_KEY,
    ...serviceAuth(env, "identity"),
  });
  serveService({
    app,
    name: "identity",
    port: Number(env.IDENTITY_PORT ?? 4002),
    host: env.API_HOST,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
  });
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    for (const consumer of accountErasers(db, new Redis(required("REDIS_URL")))) {
      await consumer.ensureGroup();
      onShutdown(runLoop("注销删除", () => consumer.poll(), 2_000));
    }
  }
}

if (process.argv[1]?.endsWith("identity/src/main.ts")) await main();
