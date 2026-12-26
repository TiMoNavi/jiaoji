/**
 * 联系方式服务的进程入口（13 第 3 节）。它只读写 contact_* 表（和事件去重表）：
 * 认人、名片、是否同场都经内部接口问 core。数据库账号见 packages/db/src/roles.ts。
 */
import { createDb, type Db } from "@jiaoji/db";
import { CONTACT_INTERNAL, SIGNUP_INTERNAL, IDENTITY_INTERNAL } from "@jiaoji/schema";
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
import type { Redis } from "ioredis";
import { Redis as RedisClient } from "ioredis";
import { createApp, serveService, requiredEnv } from "@jiaoji/server";
import { createContactModule } from "./index";
import { createContactApi, eraseContacts } from "./public";

export interface ContactServiceOptions {
  db: Db;
  contactKey: string;
  /** 站点来源，写接口只接受本站页面的请求 */
  origin: string;
  identityUrl: string;
  signupUrl: string;
  token: string;
  callers?: CallerHashes;
  fetch?: typeof fetch;
}

function clients(options: ContactServiceOptions) {
  const { identityUrl, signupUrl, token, fetch } = options;
  return {
    identity: internalClient("identity", IDENTITY_INTERNAL, { url: identityUrl, token, fetch }),
    signups: internalClient("signup", SIGNUP_INTERNAL, { url: signupUrl, token, fetch }),
  };
}

export function createContactService(options: ContactServiceOptions) {
  const { db, contactKey, origin } = options;
  const { identity, signups } = clients(options);
  const authenticate = async (request: Request) => {
    const cookie = request.headers.get("Cookie") ?? "";
    return cookie ? (await identity.authenticate({ cookie })).user_id : null;
  };
  const { app } = createApp([
    createContactModule(db, authenticate, origin, contactKey, { identity, signups }),
  ]);
  const internal = internalHandler(
    CONTACT_INTERNAL,
    createContactApi(db, contactKey, { identity, signups }),
    internalGuard("contact", "api", options),
  );
  app.post("/internal/contact/:method", (c) => internal(c.req.param("method"), c.req.raw));
  return app;
}

/** 注销删除里联系方式那一份，和 core 里同一个消费组名 */
export function createContactEraser(options: ContactServiceOptions, redis: Redis) {
  const { identity } = clients(options);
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
  const required = requiredEnv(env);
  const options: ContactServiceOptions = {
    db: createDb(required("DATABASE_URL")).db,
    contactKey: required("CONTACT_ENCRYPTION_KEY"),
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    identityUrl: required("IDENTITY_SERVICE_URL"),
    signupUrl: required("SIGNUP_SERVICE_URL"),
    ...serviceAuth(env, "contact"),
  };
  const port = Number(env.CONTACT_PORT ?? 4003);
  serveService({
    app: createContactService(options),
    name: "contact",
    port,
    host: env.API_HOST,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
  });
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    const consumer = createContactEraser(options, new RedisClient(required("REDIS_URL")));
    await consumer.ensureGroup();
    onShutdown(runLoop("注销删除", () => consumer.poll(), 2_000));
  }
}

if (process.argv[1]?.endsWith("contact/src/main.ts")) await main();
