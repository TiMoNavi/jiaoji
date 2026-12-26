/**
 * 画像服务的进程入口（13 第 3 节）：画像事实、版式、确认与发布，以及访谈用的 profile.* / ui.* 工具。
 * 它只读写自己的表；认人和名片问 identity，活动问 event，对话、联系方式、材料各问归属的服务。
 */
import { createDb, type Db } from "@jiaoji/db";
import {
  AGENT_INTERNAL,
  CONTACT_INTERNAL,
  EVENT_INTERNAL,
  FILE_INTERNAL,
  SIGNUP_INTERNAL,
  IDENTITY_INTERNAL,
  MATERIAL_INTERNAL,
  PROFILE_INTERNAL,
  TOOL_INTERNAL,
} from "@jiaoji/schema";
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
import { identityDirectory, serveService, requiredEnv } from "@jiaoji/server";
import { remoteConversations } from "@jiaoji/server";
import { createApp } from "@jiaoji/server";
import { createToolApi } from "@jiaoji/server";
import { createProfileModule } from "./index";
import { createProfileApi, eraseProfile } from "./public";

export interface ProfileServiceOptions {
  db: Db;
  origin: string;
  identityUrl: string;
  eventUrl: string;
  signupUrl: string;
  agentUrl: string;
  contactUrl: string;
  materialUrl: string;
  fileUrl?: string;
  token: string;
  callers?: CallerHashes;
  fetch?: typeof fetch;
}

function clients(options: ProfileServiceOptions) {
  const { token, fetch } = options;
  const at = (url: string) => ({ url, token, fetch });
  return {
    identity: internalClient("identity", IDENTITY_INTERNAL, at(options.identityUrl)),
    events: internalClient("event", EVENT_INTERNAL, at(options.eventUrl)),
    signups: internalClient("signup", SIGNUP_INTERNAL, at(options.signupUrl)),
    agent: internalClient("agent", AGENT_INTERNAL, at(options.agentUrl)),
    contacts: internalClient("contact", CONTACT_INTERNAL, at(options.contactUrl)),
    files: options.fileUrl ? internalClient("file", FILE_INTERNAL, at(options.fileUrl)) : undefined,
    materials: internalClient("material", MATERIAL_INTERNAL, at(options.materialUrl)),
  };
}

export function createProfileServiceApp(options: ProfileServiceOptions) {
  const { db, origin } = options;
  const { identity, events, signups, agent, contacts, materials, files } = clients(options);
  const authenticate = async (request: Request) => {
    const cookie = request.headers.get("Cookie") ?? "";
    return cookie ? (await identity.authenticate({ cookie })).user_id : null;
  };
  const profile = createProfileModule(db, authenticate, origin, {
    identity: identityDirectory(identity),
    signups,
    contacts,
    files,
    materials,
    conversations: remoteConversations(agent),
    defaultEvent: async (userId) => (await signups.currentEvent({ user_id: userId })).event_id,
    eventContext: async (eventId) => (await events.context({ event_id: eventId })).context,
  });
  const { app } = createApp([profile.register]);
  const api = internalHandler(
    PROFILE_INTERNAL,
    createProfileApi(db, { page: (id) => profile.service.published(id), identity, signups }),
    internalGuard("profile", "api", options),
  );
  app.post("/internal/profile/:method", (c) => api(c.req.param("method"), c.req.raw));
  const tools = internalHandler(
    TOOL_INTERNAL,
    createToolApi(profile.tools),
    internalGuard("profile", "tools", options),
  );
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
  const required = requiredEnv(env);
  const options: ProfileServiceOptions = {
    db: createDb(required("DATABASE_URL")).db,
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    identityUrl: required("IDENTITY_SERVICE_URL"),
    eventUrl: required("EVENT_SERVICE_URL"),
    signupUrl: required("SIGNUP_SERVICE_URL"),
    agentUrl: required("AGENT_SERVICE_URL"),
    contactUrl: required("CONTACT_SERVICE_URL"),
    materialUrl: required("MATERIAL_SERVICE_URL"),
    fileUrl: required("FILE_SERVICE_URL"),
    ...serviceAuth(env, "profile"),
  };
  const app = createProfileServiceApp(options);
  const port = Number(env.PROFILE_PORT ?? 4007);
  serveService({
    app,
    name: "profile",
    port,
    host: env.API_HOST,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
  });
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    const consumer = createProfileEraser(options, new Redis(required("REDIS_URL")));
    await consumer.ensureGroup();
    onShutdown(runLoop("注销删除", () => consumer.poll(), 2_000));
  }
}

if (process.argv[1]?.endsWith("profile/src/main.ts")) await main();
