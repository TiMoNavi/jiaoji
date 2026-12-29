/**
 * 联系方式服务的进程入口（13 第 3 节）。它只读写 contact_* 表和共享事件表。
 * 向账号和活动核实身份、入场及通知，推荐来自入口的具名凭据。数据库账号见 packages/db/src/roles.ts。
 */
import { createDb, type Db } from "@jiaoji/db";
import {
  CONTACT_INTERNAL,
  CONTACT_SUBMISSION,
  SIGNUP_INTERNAL,
  IDENTITY_INTERNAL,
  EVENT_INTERNAL,
  NOTIFY_DELIVERY,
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
import type { Redis } from "ioredis";
import { Redis as RedisClient } from "ioredis";
import { createApp, serveService, requiredEnv } from "@jiaoji/server";
import { createContactModule, createContactSubmission } from "./index";
import { deliverIntroduction } from "./delivery";
import { canOpenIntroduction } from "./notifications";
import { dailyRequestLimit, pendingLimit, withdrawResendLimit } from "./limits";
import { expireIntroductions } from "./retention";
import { createContactApi, eraseContacts } from "./public";

export interface ContactServiceOptions {
  db: Db;
  contactKey: string;
  dailyRequestLimit?: number;
  pendingLimit?: number;
  withdrawResendLimit?: number;
  /** 站点来源，写接口只接受本站页面的请求 */
  origin: string;
  identityUrl: string;
  eventUrl: string;
  token: string;
  callers?: CallerHashes;
  fetch?: typeof fetch;
}

function clients(options: ContactServiceOptions) {
  const { identityUrl, eventUrl, token, fetch } = options;
  return {
    dailyRequestLimit: dailyRequestLimit.parse(options.dailyRequestLimit),
    pendingLimit: pendingLimit.parse(options.pendingLimit),
    withdrawResendLimit: withdrawResendLimit.parse(options.withdrawResendLimit),
    identity: internalClient("identity", IDENTITY_INTERNAL, { url: identityUrl, token, fetch }),
    signups: internalClient("signup", SIGNUP_INTERNAL, { url: eventUrl, token, fetch }),
    events: internalClient("event", EVENT_INTERNAL, { url: eventUrl, token, fetch }),
    delivery: internalClient("notify", NOTIFY_DELIVERY, { url: eventUrl, token, fetch }),
  };
}

function contactInternal(options: ContactServiceOptions, sources: ReturnType<typeof clients>) {
  const contract = { ...CONTACT_INTERNAL, ...CONTACT_SUBMISSION };
  const api = {
    ...createContactApi(options.db, options.contactKey, sources),
    ...createContactSubmission(options.db, sources),
  };
  return internalHandler(contract, api, internalGuard("contact", "api", options));
}

export function createContactService(options: ContactServiceOptions) {
  const { db, contactKey, origin } = options;
  const sources = clients(options);
  const authenticate = async (request: Request) => {
    const cookie = request.headers.get("Cookie") ?? "";
    return cookie ? (await sources.identity.authenticate({ cookie })).user_id : null;
  };
  const { app } = createApp([createContactModule(db, authenticate, origin, contactKey, sources)]);
  const internal = contactInternal(options, sources);
  app.post("/internal/contact/:method", async (c) => {
    const response = await internal(c.req.param("method"), c.req.raw);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  });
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

/** 只有开启事件消费时才执行后台清理。关闭期间，请求本身仍按活动期限屏蔽明细。 */
export function createContactSweep(options: ContactServiceOptions) {
  const { events } = clients(options);
  const runtime = { db: options.db, events, clock: () => new Date() };
  return () => expireIntroductions(runtime);
}

async function main(env = process.env) {
  const required = requiredEnv(env);
  const options: ContactServiceOptions = {
    db: createDb(required("DATABASE_URL")).db,
    contactKey: required("CONTACT_ENCRYPTION_KEY"),
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    dailyRequestLimit: dailyRequestLimit.parse(env.CONTACT_DAILY_REQUEST_LIMIT),
    pendingLimit: pendingLimit.parse(env.MATCH_PENDING_LIMIT),
    withdrawResendLimit: withdrawResendLimit.parse(env.CONTACT_WITHDRAW_RESEND_LIMIT),
    identityUrl: required("IDENTITY_SERVICE_URL"),
    eventUrl: required("EVENT_SERVICE_URL"),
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
    const sources = clients(options);
    const deliver = () =>
      deliverIntroduction(sources.delivery, async (input) => ({
        available: await canOpenIntroduction(options.db, sources, input),
      }));
    onShutdown(runLoop("复核好友通知", deliver, 1_000));
    const consumer = createContactEraser(options, new RedisClient(required("REDIS_URL")));
    await consumer.ensureGroup();
    onShutdown(runLoop("注销删除", () => consumer.poll(), 2_000));
    onShutdown(runLoop("清理过期介绍", createContactSweep(options), 3_600_000));
  }
}

if (process.argv[1]?.endsWith("contact/src/main.ts")) await main();
