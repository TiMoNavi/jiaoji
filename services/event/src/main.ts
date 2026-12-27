/**
 * 活动服务的进程入口（13 第 3 节）：活动、成员、邀请码、广场，以及办活动对话用的 event.* 工具。
 * 它只读写自己的表；认人和名片问 identity，对话问 agent，谁报了名问 signup。
 */
import { createDb, type Db } from "@jiaoji/db";
import {
  AGENT_INTERNAL,
  ACTIVITY_INTERNAL,
  EVENT_INTERNAL,
  IDENTITY_INTERNAL,
  SIGNUP_INTERNAL,
  ROSTER_INTERNAL,
  TOOL_INTERNAL,
} from "@jiaoji/schema";
import {
  createConsumer,
  internalClient,
  internalHandler,
  redisRateLimiter,
  internalGuard,
  runLoop,
  onShutdown,
  serviceAuth,
  type CallerHashes,
} from "@jiaoji/service-kit";
import { Redis } from "ioredis";
import { cardReader, remoteSession, serveService, requiredEnv } from "@jiaoji/server";
import { remoteConversations } from "@jiaoji/server";
import { createApp } from "@jiaoji/server";
import { createDrafterFromEnv, createEventModule, DRAFT_RULE } from "./index";
import { advanceDuePhases } from "./phases/advance";
import { sendRetentionReminders } from "./retention";
import { createEventApi, eraseEventContent } from "./public";
import { createToolApi } from "@jiaoji/server";
import { createObjectStoreFromEnv, type ObjectStore } from "@jiaoji/server";

export interface EventServiceOptions {
  db: Db;
  origin: string;
  identityUrl: string;
  agentUrl: string;
  signupUrl: string;
  rosterUrl: string;
  activityUrl: string;
  token: string;
  callers?: CallerHashes;
  objects?: ObjectStore;
  drafter?: ReturnType<typeof createDrafterFromEnv>;
  fetch?: typeof fetch;
  drafts?: Parameters<typeof createEventModule>[3]["drafts"];
}

function clients({
  identityUrl,
  agentUrl,
  signupUrl,
  rosterUrl,
  activityUrl,
  token,
  fetch,
}: EventServiceOptions) {
  const at = (url: string) => ({ url, token, fetch });
  return {
    identity: internalClient("identity", IDENTITY_INTERNAL, at(identityUrl)),
    agent: internalClient("agent", AGENT_INTERNAL, at(agentUrl)),
    activities: internalClient("activity", ACTIVITY_INTERNAL, at(activityUrl)),
    rosters: internalClient("roster", ROSTER_INTERNAL, at(rosterUrl)),
    signups: internalClient("signup", SIGNUP_INTERNAL, at(signupUrl)),
  };
}

export function createEventServiceApp(options: EventServiceOptions) {
  const { db, origin, objects, drafter } = options;
  const { identity, agent, signups, rosters, activities } = clients(options);
  const cards = cardReader(identity);
  const events = createEventModule(db, remoteSession(identity), origin, {
    drafter,
    objects,
    conversations: remoteConversations(agent),
    signups,
    rosters,
    activities,
    cards,
    drafts: options.drafts,
  });
  const { app } = createApp([events.register]);
  const api = internalHandler(
    EVENT_INTERNAL,
    createEventApi(events.service, events.plaza),
    internalGuard("event", "api", options),
  );
  app.post("/internal/event/:method", (c) => api(c.req.param("method"), c.req.raw));
  const tools = internalHandler(
    TOOL_INTERNAL,
    createToolApi(events.tools),
    internalGuard("event", "tools", options),
  );
  app.post("/internal/tools/:method", (c) => tools(c.req.param("method"), c.req.raw));
  return app;
}

/** 注销删除里活动那一份，和 core 里同一个消费组名 */
export function createEventEraser(options: EventServiceOptions, redis: Redis) {
  const { identity } = clients(options);
  return createConsumer({
    db: options.db,
    redis,
    name: "event-erase",
    handlers: {
      "account.deletion_requested": async ({ payload }, tx) => {
        const { deleting } = await identity.isDeleting({ user_id: payload.user_id });
        if (deleting) await eraseEventContent(tx, options.objects ?? null, payload.user_id);
      },
    },
  });
}

async function main(env = process.env) {
  const required = requiredEnv(env);
  const options: EventServiceOptions = {
    db: createDb(required("DATABASE_URL")).db,
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    identityUrl: required("IDENTITY_SERVICE_URL"),
    agentUrl: required("AGENT_SERVICE_URL"),
    signupUrl: required("SIGNUP_SERVICE_URL"),
    rosterUrl: required("ROSTER_SERVICE_URL"),
    activityUrl: required("ACTIVITY_SERVICE_URL"),
    ...serviceAuth(env, "event"),
    objects: createObjectStoreFromEnv(env),
    drafter: createDrafterFromEnv(env),
    // 配了 Redis 时限频记在 Redis，活动服务可以多开几个实例
    ...(env.REDIS_URL
      ? { drafts: redisRateLimiter(new Redis(env.REDIS_URL), "event-draft", DRAFT_RULE) }
      : {}),
  };
  const app = createEventServiceApp(options);
  const port = Number(env.EVENT_PORT ?? 4008);
  serveService({
    app,
    name: "event",
    port,
    host: env.API_HOST,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
  });
  onShutdown(runLoop("时段切换", () => advanceDuePhases(options.db), 5_000));
  onShutdown(runLoop("资料导出提醒", () => sendRetentionReminders(options.db), 60_000));
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    const consumer = createEventEraser(options, new Redis(required("REDIS_URL")));
    await consumer.ensureGroup();
    onShutdown(runLoop("注销删除", () => consumer.poll(), 2_000));
  }
}

if (process.argv[1]?.endsWith("event/src/main.ts")) await main();
