/**
 * 初步资料服务的进程入口（13 第 3 节）。只读写 onboarding schema，认人问 identity。
 */
import { createDb, type Db } from "@jiaoji/db";
import { createApp, remoteSession, requiredEnv, serveService } from "@jiaoji/server";
import { IDENTITY_INTERNAL, ONBOARDING_INTERNAL } from "@jiaoji/schema";
import {
  createConsumer,
  internalClient,
  internalGuard,
  internalHandler,
  type CallerHashes,
  onShutdown,
  runLoop,
  serviceAuth,
} from "@jiaoji/service-kit";
import { Redis } from "ioredis";
import { createOnboardingModule } from "./index";
import { createOnboardingApi, eraseOnboarding } from "./public";

export interface OnboardingServiceOptions {
  db: Db;
  origin: string;
  identityUrl: string;
  token: string;
  callers?: CallerHashes;
  clock?: () => Date;
  fetch?: typeof fetch;
}

const identityOf = ({ identityUrl, token, fetch }: OnboardingServiceOptions) =>
  internalClient("identity", IDENTITY_INTERNAL, { url: identityUrl, token, fetch });

export function createOnboardingServiceApp(options: OnboardingServiceOptions) {
  const { db, origin, clock } = options;
  const { register } = createOnboardingModule(
    db,
    remoteSession(identityOf(options)),
    origin,
    clock,
  );
  const { app } = createApp([register]);
  const api = internalHandler(
    ONBOARDING_INTERNAL,
    createOnboardingApi(db, clock),
    internalGuard("onboarding", "api", options),
  );
  app.post("/internal/onboarding/:method", (c) => api(c.req.param("method"), c.req.raw));
  return app;
}

export function createOnboardingEraser(options: OnboardingServiceOptions, redis: Redis) {
  const identity = identityOf(options);
  return createConsumer({
    db: options.db,
    redis,
    name: "onboarding-erase",
    handlers: {
      "account.deletion_requested": async ({ payload }, tx) => {
        const { deleting } = await identity.isDeleting({ user_id: payload.user_id });
        if (deleting) await eraseOnboarding(tx, payload.user_id);
      },
    },
  });
}

async function main(env = process.env) {
  const required = requiredEnv(env);
  const redisUrl = required("REDIS_URL");
  const options: OnboardingServiceOptions = {
    db: createDb(required("DATABASE_URL")).db,
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    identityUrl: required("IDENTITY_SERVICE_URL"),
    ...serviceAuth(env, "onboarding"),
  };
  serveService({
    app: createOnboardingServiceApp(options),
    name: "onboarding",
    port: Number(env.ONBOARDING_PORT ?? 4013),
    host: env.API_HOST,
    databaseUrl: env.DATABASE_URL,
    redisUrl,
  });
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    const consumer = createOnboardingEraser(options, new Redis(redisUrl));
    await consumer.ensureGroup();
    onShutdown(runLoop("注销删除", () => consumer.poll(), 2_000));
  }
}

if (process.argv[1]?.endsWith("onboarding/src/main.ts")) await main();
