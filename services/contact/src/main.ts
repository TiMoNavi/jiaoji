/**
 * 联系方式服务的进程入口（13 第 3 节）。它只读写 contact_* 表和共享事件表。
 * 账号、活动、成员和推荐来源都向对应服务核验。数据库账号见 packages/db/src/roles.ts。
 */
import { createDb, type Db } from "@jiaoji/db";
import {
  CONTACT_INTERNAL,
  CONTACT_EXCHANGE,
  SIGNUP_INTERNAL,
  IDENTITY_INTERNAL,
  EVENT_INTERNAL,
  MATCH_INTERNAL,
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
import { createContactModule } from "./index";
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
  signupUrl: string;
  eventUrl: string;
  matchUrl: string;
  token: string;
  callers?: CallerHashes;
  fetch?: typeof fetch;
}

function clients(options: ContactServiceOptions) {
  const { identityUrl, signupUrl, token, fetch } = options;
  return {
    dailyRequestLimit: dailyRequestLimit.parse(options.dailyRequestLimit),
    pendingLimit: pendingLimit.parse(options.pendingLimit),
    withdrawResendLimit: withdrawResendLimit.parse(options.withdrawResendLimit),
    identity: internalClient("identity", IDENTITY_INTERNAL, { url: identityUrl, token, fetch }),
    signups: internalClient("signup", SIGNUP_INTERNAL, { url: signupUrl, token, fetch }),
    events: internalClient("event", EVENT_INTERNAL, { url: options.eventUrl, token, fetch }),
    match: internalClient("match", MATCH_INTERNAL, { url: options.matchUrl, token, fetch }),
  };
}

/** 服务级许可之外再按方法缩小范围，推荐和通知都没有读写渠道的权限。 */
export function contactCallers(method: string, callers: CallerHashes) {
  let allowed = ["api"];
  if (Object.hasOwn(CONTACT_EXCHANGE, method)) allowed = ["match"];
  else if (method === "notificationTarget" || method === "availableIntroductions")
    allowed = ["notify"];
  else if (method === "connected") allowed = ["profile", "api"];
  return Object.fromEntries(Object.entries(callers).filter(([name]) => allowed.includes(name)));
}

function contactInternal(options: ContactServiceOptions, sources: ReturnType<typeof clients>) {
  const api = createContactApi(options.db, options.contactKey, sources);
  return (method: string, request: Request) => {
    // 共享令牌无法区分来源，只为原有方法保留兼容。
    const named = [
      "meetingSource",
      "pending",
      "availableIntroductions",
      "incomingSource",
      "contactSection",
      "contactImage",
      "qrSettings",
      "setQrAudience",
      "confirmRead",
    ].includes(method);
    const callers = options.callers
      ? contactCallers(method, options.callers)
      : named
        ? {}
        : undefined;
    const guard = internalGuard("contact", "api", { token: options.token, callers });
    const handle = internalHandler(CONTACT_INTERNAL, api, guard);
    return handle(method, request);
  };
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
    signupUrl: required("SIGNUP_SERVICE_URL"),
    eventUrl: required("EVENT_SERVICE_URL"),
    matchUrl: required("MATCH_SERVICE_URL"),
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
    onShutdown(runLoop("清理过期介绍", createContactSweep(options), 3_600_000));
  }
}

if (process.argv[1]?.endsWith("contact/src/main.ts")) await main();
