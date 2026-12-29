/** 活动进程集中读取环境、启动端口。各模块的表、迁移和公开函数独立。 */
import { createDb } from "@jiaoji/db";
import { redisRateLimiter, serviceAuth } from "@jiaoji/service-kit";
import { createObjectStoreFromEnv, requiredEnv, serveService } from "@jiaoji/server";
import { Redis } from "ioredis";
import { createDrafterFromEnv, DRAFT_RULE } from "./index";
import { clients, type EventServiceOptions } from "./compose/clients";
import { ATTEMPTS, modules } from "./compose/modules";
import { routes } from "./compose/routes";
import { startJobs } from "./compose/consumers";

export type { EventServiceOptions } from "./compose/clients";

export function createEventServiceApp(options: EventServiceOptions) {
  return routes(modules(options, clients(options)), options);
}

function fromEnvironment(env: NodeJS.ProcessEnv): EventServiceOptions {
  const required = requiredEnv(env);
  const limits = env.REDIS_URL ? new Redis(env.REDIS_URL) : undefined;
  return {
    db: createDb(required("DATABASE_URL")).db,
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    identityUrl: required("IDENTITY_SERVICE_URL"),
    fileUrl: required("FILE_SERVICE_URL"),
    agentUrl: required("AGENT_SERVICE_URL"),
    contactUrl: required("CONTACT_SERVICE_URL"),
    profileUrl: required("PROFILE_SERVICE_URL"),
    ...serviceAuth(env, "event"),
    objects: createObjectStoreFromEnv(env),
    drafter: createDrafterFromEnv(env),
    drafts: limits ? redisRateLimiter(limits, "event-draft", DRAFT_RULE) : undefined,
    attempts: limits ? redisRateLimiter(limits, "roster-claim", ATTEMPTS) : undefined,
    introductionWindowMs: env.NOTIFY_INTRODUCTION_WINDOW_MS
      ? Number(env.NOTIFY_INTRODUCTION_WINDOW_MS)
      : undefined,
  };
}

async function main(env = process.env) {
  const options = fromEnvironment(env);
  const group = modules(options, clients(options));
  serveService({
    app: routes(group, options),
    name: "event",
    port: Number(env.EVENT_PORT ?? 4008),
    host: env.API_HOST,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
  });
  const enabled = env.EVENT_CONSUMERS_ENABLED === "1";
  await startJobs(options, group, enabled ? requiredEnv(env)("REDIS_URL") : undefined);
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("event/src/main.ts")) await main();
