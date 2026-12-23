/**
 * 画像服务的进程入口（13 第 3 节）：画像事实、版式、确认与发布，以及访谈用的 profile.* / ui.* 工具。
 * 它只读写自己的表；认人和名片问 identity，活动问 event，对话、联系方式、材料各问归属的服务。
 */
import { serve } from "@hono/node-server";
import { createDb, type Db } from "@jiaoji/db";
import {
  AGENT_INTERNAL,
  CONTACT_INTERNAL,
  EVENT_INTERNAL,
  IDENTITY_INTERNAL,
  MATERIAL_INTERNAL,
  PROFILE_INTERNAL,
  TOOL_INTERNAL,
} from "@jiaoji/schema";
import {
  createConsumer,
  internalClient,
  internalHandler,
  requireInternalToken,
  runLoop,
} from "@jiaoji/service-kit";
import { Redis } from "ioredis";
import { identityDirectory } from "./account/public";
import { remoteConversations } from "./agent/public";
import { createApp } from "./app";
import { createToolApi } from "./mcp/remote";
import { createProfileModule } from "./profile";
import { createProfileApi, eraseProfile } from "./profile/public";

export interface ProfileServiceOptions {
  db: Db;
  origin: string;
  /** core 的内网地址（identity、event） */
  coreUrl: string;
  /** identity 单独部署时的内网地址；不填就问 core */
  identityUrl?: string;
  /** event 单独部署时的内网地址；不填就问 core */
  eventUrl?: string;
  agentUrl: string;
  contactUrl: string;
  materialUrl: string;
  token: string;
  fetch?: typeof fetch;
}

function clients(options: ProfileServiceOptions) {
  const { token, fetch } = options;
  const at = (url: string) => ({ url, token, fetch });
  return {
    identity: internalClient(
      "identity",
      IDENTITY_INTERNAL,
      at(options.identityUrl ?? options.coreUrl),
    ),
    events: internalClient("event", EVENT_INTERNAL, at(options.eventUrl ?? options.coreUrl)),
    agent: internalClient("agent", AGENT_INTERNAL, at(options.agentUrl)),
    contacts: internalClient("contact", CONTACT_INTERNAL, at(options.contactUrl)),
    materials: internalClient("material", MATERIAL_INTERNAL, at(options.materialUrl)),
  };
}

export function createProfileServiceApp(options: ProfileServiceOptions) {
  const { db, origin, token } = options;
  const { identity, events, agent, contacts, materials } = clients(options);
  const authenticate = async (request: Request) => {
    const cookie = request.headers.get("Cookie") ?? "";
    return cookie ? (await identity.authenticate({ cookie })).user_id : null;
  };
  const profile = createProfileModule(db, authenticate, origin, {
    identity: identityDirectory(identity),
    events,
    contacts,
    materials,
    conversations: remoteConversations(agent),
    defaultEvent: async (userId) => (await events.currentEvent({ user_id: userId })).event_id,
    eventContext: async (eventId) => (await events.context({ event_id: eventId })).context,
  });
  const { app } = createApp([profile.register]);
  const api = internalHandler(
    PROFILE_INTERNAL,
    createProfileApi(db, { page: (id) => profile.service.published(id) }),
    token,
  );
  app.post("/internal/profile/:method", (c) => api(c.req.param("method"), c.req.raw));
  const tools = internalHandler(TOOL_INTERNAL, createToolApi(profile.tools), token);
  app.post("/internal/tools/:method", (c) => tools(c.req.param("method"), c.req.raw));
  return app;
}

/** 注销删除里画像那一份，和 core 里同一个消费组名 */
export function createProfileEraser(options: ProfileServiceOptions, redis: Redis) {
  const { identity } = clients(options);
  return createConsumer({
    db: options.db,
    redis,
    name: "profile-erase",
    handlers: {
      "account.deletion_requested": async ({ payload }, tx) => {
        const { deleting } = await identity.isDeleting({ user_id: payload.user_id });
        if (deleting) await eraseProfile(tx, payload.user_id);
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
  const options: ProfileServiceOptions = {
    db: createDb(required("DATABASE_URL")).db,
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    coreUrl: required("CORE_INTERNAL_URL"),
    identityUrl: env.IDENTITY_SERVICE_URL || undefined,
    eventUrl: env.EVENT_SERVICE_URL || undefined,
    agentUrl: required("AGENT_SERVICE_URL"),
    contactUrl: required("CONTACT_SERVICE_URL"),
    materialUrl: required("MATERIAL_SERVICE_URL"),
    token: requireInternalToken(env.INTERNAL_SERVICE_TOKEN),
  };
  const app = createProfileServiceApp(options);
  const port = Number(env.PROFILE_PORT ?? 4007);
  serve({ fetch: app.fetch, port, hostname: env.API_HOST ?? "127.0.0.1" }, (info) => {
    console.info(`profile 已启动：http://localhost:${info.port}`);
  });
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    const consumer = createProfileEraser(options, new Redis(required("REDIS_URL")));
    await consumer.ensureGroup();
    runLoop("注销删除", () => consumer.poll(), 2_000);
  }
}

if (process.argv[1]?.endsWith("profile-service.ts")) await main();
