/**
 * 名单服务的进程入口（13 第 3 节）。只读写 roster schema；认人和换摘要问 identity，
 * 入场问 event，初步资料写进 onboarding。
 */
import { createDb, type Db } from "@jiaoji/db";
import { createApp, remoteSession, requiredEnv, serveService } from "@jiaoji/server";
import {
  EVENT_INTERNAL,
  SIGNUP_INTERNAL,
  IDENTITY_INTERNAL,
  ONBOARDING_INTERNAL,
  ROSTER_INTERNAL,
} from "@jiaoji/schema";
import {
  createConsumer,
  internalClient,
  internalGuard,
  internalHandler,
  type CallerHashes,
  memoryRateLimiter,
  onShutdown,
  redisRateLimiter,
  runLoop,
  serviceAuth,
  type RateLimiter,
} from "@jiaoji/service-kit";
import { Redis } from "ioredis";
import { createRosterModule } from "./index";
import { createRosterApi, eraseRosterUser, removeEventRoster } from "./public";
import { createRosterService } from "./service";
import { revokeClearance } from "./forms/clearance";

/** 学号、核验码、链接认领：每人每场一小时 10 次 */
const ATTEMPTS = { limit: 10, windowMs: 3600_000 };

export interface RosterServiceOptions {
  db: Db;
  origin: string;
  identityUrl: string;
  eventUrl: string;
  signupUrl: string;
  onboardingUrl: string;
  token: string;
  callers?: CallerHashes;
  attempts?: RateLimiter;
  clock?: () => Date;
  fetch?: typeof fetch;
}

function clients({
  identityUrl,
  eventUrl,
  signupUrl,
  onboardingUrl,
  token,
  fetch,
}: RosterServiceOptions) {
  return {
    identity: internalClient("identity", IDENTITY_INTERNAL, { url: identityUrl, token, fetch }),
    events: internalClient("event", EVENT_INTERNAL, { url: eventUrl, token, fetch }),
    signups: internalClient("signup", SIGNUP_INTERNAL, { url: signupUrl, token, fetch }),
    onboarding: internalClient("onboarding", ONBOARDING_INTERNAL, {
      url: onboardingUrl,
      token,
      fetch,
    }),
  };
}

export function createRosterServiceApp(options: RosterServiceOptions) {
  const { db, origin, clock, attempts = memoryRateLimiter(ATTEMPTS) } = options;
  const { identity, events, signups, onboarding } = clients(options);
  const service = createRosterService(db, {
    identity,
    events,
    signups,
    onboarding,
    attempts,
    clock,
  });
  const { app } = createApp([
    createRosterModule(service, remoteSession(identity), origin).register,
  ]);
  const api = internalHandler(
    ROSTER_INTERNAL,
    createRosterApi(db, { events, signups, clock }),
    internalGuard("roster", "api", options),
  );
  app.post("/internal/roster/:method", (c) => api(c.req.param("method"), c.req.raw));
  return { app, sweep: service.sweep };
}

export function createRosterCleaner(options: RosterServiceOptions, redis: Redis) {
  const { identity } = clients(options);
  return createConsumer({
    db: options.db,
    redis,
    name: "roster-erase",
    handlers: {
      "account.deletion_requested": async ({ payload }, tx) => {
        const { deleting } = await identity.isDeleting({ user_id: payload.user_id });
        if (deleting) await eraseRosterUser(tx, payload.user_id);
      },
      "event.member.changed": async ({ payload }, tx) => {
        if (payload.state === "left" || payload.state === "removed") {
          await revokeClearance(tx, payload.event_id, payload.user_id);
        }
      },
      "event.deleted": async ({ payload }, tx) => {
        await removeEventRoster(tx, payload.event_id);
      },
    },
  });
}

async function main(env = process.env) {
  const required = requiredEnv(env);
  const redisUrl = required("REDIS_URL");
  const options: RosterServiceOptions = {
    db: createDb(required("DATABASE_URL")).db,
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    identityUrl: required("IDENTITY_SERVICE_URL"),
    eventUrl: required("EVENT_SERVICE_URL"),
    signupUrl: required("SIGNUP_SERVICE_URL"),
    onboardingUrl: required("ONBOARDING_SERVICE_URL"),
    attempts: redisRateLimiter(new Redis(redisUrl), "roster-claim", ATTEMPTS),
    ...serviceAuth(env, "roster"),
  };
  const { app, sweep } = createRosterServiceApp(options);
  serveService({
    app,
    name: "roster",
    port: Number(env.ROSTER_PORT ?? 4012),
    host: env.API_HOST,
    databaseUrl: env.DATABASE_URL,
    redisUrl,
  });
  onShutdown(
    runLoop(
      "清理过期报名核对锁",
      async () => {
        await sweep();
        return 0;
      },
      3600_000,
    ),
  );
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    const consumer = createRosterCleaner(options, new Redis(redisUrl));
    await consumer.ensureGroup();
    onShutdown(runLoop("注销删除", () => consumer.poll(), 2_000));
  }
}

if (process.argv[1]?.endsWith("roster/src/main.ts")) await main();
