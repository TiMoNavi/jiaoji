/**
 * 报名服务的进程入口（13 第 3 节）：谁报了哪场活动、是什么身份。
 * 它只读写自己的表；活动状态和名额问 event，认人和名片问 identity，谁发布过画像问 profile。
 * 必填报名题是否答完只问 roster，不接收答卷内容。
 */
import { createDb, type Db } from "@jiaoji/db";
import {
  EVENT_INTERNAL,
  IDENTITY_INTERNAL,
  PROFILE_INTERNAL,
  ROSTER_INTERNAL,
  SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import { cardReader, createApp, remoteSession, requiredEnv, serveService } from "@jiaoji/server";
import {
  createConsumer,
  internalClient,
  internalGuard,
  internalHandler,
  onShutdown,
  runLoop,
  serviceAuth,
  type CallerHashes,
} from "@jiaoji/service-kit";
import { Redis } from "ioredis";
import { createSignupModule } from "./index";
import { createSignupApi, eraseSignups } from "./public";

export interface SignupServiceOptions {
  db: Db;
  origin: string;
  identityUrl: string;
  eventUrl: string;
  profileUrl: string;
  rosterUrl: string;
  token: string;
  callers?: CallerHashes;
  clock?: () => Date;
  fetch?: typeof fetch;
}

function clients({
  identityUrl,
  eventUrl,
  profileUrl,
  rosterUrl,
  token,
  fetch,
}: SignupServiceOptions) {
  const at = (url: string) => ({ url, token, fetch });
  return {
    identity: internalClient("identity", IDENTITY_INTERNAL, at(identityUrl)),
    events: internalClient("event", EVENT_INTERNAL, at(eventUrl)),
    profiles: internalClient("profile", PROFILE_INTERNAL, at(profileUrl)),
    rosters: internalClient("roster", ROSTER_INTERNAL, at(rosterUrl)),
  };
}

export function createSignupServiceApp(options: SignupServiceOptions) {
  const { db, origin, clock } = options;
  const { identity, events, profiles, rosters } = clients(options);
  const signup = createSignupModule(db, remoteSession(identity), origin, {
    clock,
    events,
    publications: profiles,
    rosters,
    cards: cardReader(identity),
  });
  const { app } = createApp([signup.register]);
  const api = internalHandler(
    SIGNUP_INTERNAL,
    createSignupApi(signup.service),
    internalGuard("signup", "api", options),
  );
  app.post("/internal/signup/:method", (c) => api(c.req.param("method"), c.req.raw));
  return app;
}

/** 注销删除里报名记录那一份 */
export function createSignupEraser(options: SignupServiceOptions, redis: Redis) {
  const { identity } = clients(options);
  return createConsumer({
    db: options.db,
    redis,
    name: "signup-erase",
    handlers: {
      "account.deletion_requested": async ({ payload }, tx) => {
        const { deleting } = await identity.isDeleting({ user_id: payload.user_id });
        if (deleting) await eraseSignups(tx, payload.user_id);
      },
    },
  });
}

async function main(env = process.env) {
  const required = requiredEnv(env);
  const options: SignupServiceOptions = {
    db: createDb(required("DATABASE_URL")).db,
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    identityUrl: required("IDENTITY_SERVICE_URL"),
    eventUrl: required("EVENT_SERVICE_URL"),
    profileUrl: required("PROFILE_SERVICE_URL"),
    rosterUrl: required("ROSTER_SERVICE_URL"),
    ...serviceAuth(env, "signup"),
  };
  const app = createSignupServiceApp(options);
  serveService({
    app,
    name: "signup",
    port: Number(env.SIGNUP_PORT ?? 4014),
    host: env.API_HOST,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
  });
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    const consumer = createSignupEraser(options, new Redis(required("REDIS_URL")));
    await consumer.ensureGroup();
    onShutdown(runLoop("注销删除", () => consumer.poll(), 2_000));
  }
}

if (process.argv[1]?.endsWith("signup/src/main.ts")) await main();
