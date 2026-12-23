/**
 * 联系方式服务的进程入口（13 第 3 节）。它只读写 contact_* 表（和事件去重表）：
 * 认人、名片、是否同场都经内部接口问 core。数据库账号见 packages/db/src/roles.ts。
 */
import { serve } from "@hono/node-server";
import { createDb, type Db } from "@jiaoji/db";
import { CONTACT_INTERNAL, EVENT_INTERNAL, IDENTITY_INTERNAL } from "@jiaoji/schema";
import {
  createConsumer,
  internalClient,
  internalHandler,
  requireInternalToken,
  runLoop,
} from "@jiaoji/service-kit";
import type { Redis } from "ioredis";
import { Redis as RedisClient } from "ioredis";
import { createApp } from "./app";
import { createContactModule } from "./contacts";
import { createContactApi, eraseContacts } from "./contacts/public";

export interface ContactServiceOptions {
  db: Db;
  contactKey: string;
  /** 站点来源，写接口只接受本站页面的请求 */
  origin: string;
  /** core 的内网地址 */
  coreUrl: string;
  /** identity 单独部署时的内网地址；不填就问 core */
  identityUrl?: string;
  /** event 单独部署时的内网地址；不填就问 core */
  eventUrl?: string;
  token: string;
  fetch?: typeof fetch;
}

function coreClients(options: ContactServiceOptions) {
  const { coreUrl: url, identityUrl = url, eventUrl = url, token, fetch } = options;
  return {
    identity: internalClient("identity", IDENTITY_INTERNAL, { url: identityUrl, token, fetch }),
    events: internalClient("event", EVENT_INTERNAL, { url: eventUrl, token, fetch }),
  };
}

export function createContactService(options: ContactServiceOptions) {
  const { db, contactKey, origin, token } = options;
  const { identity, events } = coreClients(options);
  const authenticate = async (request: Request) => {
    const cookie = request.headers.get("Cookie") ?? "";
    return cookie ? (await identity.authenticate({ cookie })).user_id : null;
  };
  const { app } = createApp([
    createContactModule(db, authenticate, origin, contactKey, { identity, events }),
  ]);
  const internal = internalHandler(CONTACT_INTERNAL, createContactApi(db, contactKey), token);
  app.post("/internal/contact/:method", (c) => internal(c.req.param("method"), c.req.raw));
  return app;
}

/** 注销删除里联系方式那一份，和 core 里同一个消费组名 */
export function createContactEraser(options: ContactServiceOptions, redis: Redis) {
  const { identity } = coreClients(options);
  return createConsumer({
    db: options.db,
    redis,
    name: "contact-erase",
    handlers: {
      "account.deletion_requested": async ({ payload }, tx) => {
        const { deleting } = await identity.isDeleting({ user_id: payload.user_id });
        if (deleting) await eraseContacts(tx, payload.user_id);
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
  const options: ContactServiceOptions = {
    db: createDb(required("DATABASE_URL")).db,
    contactKey: required("CONTACT_ENCRYPTION_KEY"),
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    coreUrl: required("CORE_INTERNAL_URL"),
    identityUrl: env.IDENTITY_SERVICE_URL || undefined,
    eventUrl: env.EVENT_SERVICE_URL || undefined,
    token: requireInternalToken(env.INTERNAL_SERVICE_TOKEN),
  };
  const port = Number(env.CONTACT_PORT ?? 4003);
  serve(
    { fetch: createContactService(options).fetch, port, hostname: env.API_HOST ?? "127.0.0.1" },
    (info) => console.info(`contact 已启动：http://localhost:${info.port}`),
  );
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    const consumer = createContactEraser(options, new RedisClient(required("REDIS_URL")));
    await consumer.ensureGroup();
    runLoop("注销删除", () => consumer.poll(), 2_000);
  }
}

if (process.argv[1]?.endsWith("contact-service.ts")) await main();
