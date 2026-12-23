/**
 * 活动服务的进程入口（13 第 3 节）：活动、成员、邀请码、广场，以及办活动对话用的 event.* 工具。
 * 它只读写自己的表；认人和名片问 identity，对话问 agent，谁发布过画像问 profile。
 */
import { serve } from "@hono/node-server";
import { createDb, type Db } from "@jiaoji/db";
import {
  AGENT_INTERNAL,
  EVENT_INTERNAL,
  IDENTITY_INTERNAL,
  PROFILE_INTERNAL,
  TOOL_INTERNAL,
} from "@jiaoji/schema";
import {
  createConsumer,
  internalClient,
  internalHandler,
  redisRateLimiter,
  requireInternalToken,
  runLoop,
} from "@jiaoji/service-kit";
import { Redis } from "ioredis";
import { cardReader, remoteSession } from "@jiaoji/server";
import { remoteConversations } from "@jiaoji/server";
import { createApp } from "@jiaoji/server";
import { createDrafterFromEnv, createEventModule, DRAFT_RULE } from "./index";
import { createEventApi, eraseEventContent } from "./public";
import { createToolApi } from "@jiaoji/server";
import { createObjectStoreFromEnv, type ObjectStore } from "@jiaoji/server";

export interface EventServiceOptions {
  db: Db;
  origin: string;
  identityUrl: string;
  agentUrl: string;
  profileUrl: string;
  token: string;
  objects?: ObjectStore;
  drafter?: ReturnType<typeof createDrafterFromEnv>;
  fetch?: typeof fetch;
  drafts?: Parameters<typeof createEventModule>[3]["drafts"];
}

function clients({ identityUrl, agentUrl, profileUrl, token, fetch }: EventServiceOptions) {
  const at = (url: string) => ({ url, token, fetch });
  return {
    identity: internalClient("identity", IDENTITY_INTERNAL, at(identityUrl)),
    agent: internalClient("agent", AGENT_INTERNAL, at(agentUrl)),
    profiles: internalClient("profile", PROFILE_INTERNAL, at(profileUrl)),
  };
}

export function createEventServiceApp(options: EventServiceOptions) {
  const { db, origin, token, objects, drafter } = options;
  const { identity, agent, profiles } = clients(options);
  const cards = cardReader(identity);
  const events = createEventModule(db, remoteSession(identity), origin, {
    drafter,
    objects,
    conversations: remoteConversations(agent),
    publications: profiles,
    cards,
    drafts: options.drafts,
  });
  const { app } = createApp([events.register]);
  const api = internalHandler(EVENT_INTERNAL, createEventApi(db, events.service), token);
  app.post("/internal/event/:method", (c) => api(c.req.param("method"), c.req.raw));
  const tools = internalHandler(TOOL_INTERNAL, createToolApi(events.tools), token);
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
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`缺少 ${name}`);
    return value;
  };
  const options: EventServiceOptions = {
    db: createDb(required("DATABASE_URL")).db,
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    identityUrl: env.IDENTITY_SERVICE_URL || required("CORE_INTERNAL_URL"),
    agentUrl: required("AGENT_SERVICE_URL"),
    profileUrl: env.PROFILE_SERVICE_URL || required("CORE_INTERNAL_URL"),
    token: requireInternalToken(env.INTERNAL_SERVICE_TOKEN),
    objects: createObjectStoreFromEnv(env),
    drafter: createDrafterFromEnv(env),
    // 配了 Redis 时限频记在 Redis，活动服务可以多开几个实例
    ...(env.REDIS_URL
      ? { drafts: redisRateLimiter(new Redis(env.REDIS_URL), "event-draft", DRAFT_RULE) }
      : {}),
  };
  const app = createEventServiceApp(options);
  const port = Number(env.EVENT_PORT ?? 4008);
  serve({ fetch: app.fetch, port, hostname: env.API_HOST ?? "127.0.0.1" }, (info) => {
    console.info(`event 已启动：http://localhost:${info.port}`);
  });
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    const consumer = createEventEraser(options, new Redis(required("REDIS_URL")));
    await consumer.ensureGroup();
    runLoop("注销删除", () => consumer.poll(), 2_000);
  }
}

if (process.argv[1]?.endsWith("event/src/main.ts")) await main();
