import { createDb, type Db } from "@jiaoji/db";
import {
  ACTIVITY_INTERNAL,
  CONTACT_INTERNAL,
  EVENT_INTERNAL,
  IDENTITY_INTERNAL,
  NOTIFY_INTERNAL,
  SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import { createApp, remoteSession, requiredEnv, serveService } from "@jiaoji/server";
import {
  internalClient,
  internalGuard,
  internalHandler,
  onShutdown,
  runLoop,
  serviceAuth,
  type CallerHashes,
} from "@jiaoji/service-kit";
import { Redis } from "ioredis";
import { createNotifyModule } from "./index";
import { createNotifyConsumer, notificationPoll } from "./consume";
import { targetResolver } from "./targets";

export interface NotifyServiceOptions {
  db: Db;
  origin: string;
  identityUrl: string;
  eventUrl: string;
  signupUrl: string;
  activityUrl: string;
  contactUrl: string;
  token: string;
  callers?: CallerHashes;
  clock?: () => Date;
  introductionWindowMs?: number;
  fetch?: typeof fetch;
}

function clients(options: NotifyServiceOptions) {
  const at = (url: string) => ({ url, token: options.token, fetch: options.fetch });
  const events = internalClient("event", EVENT_INTERNAL, at(options.eventUrl));
  const activities = internalClient("activity", ACTIVITY_INTERNAL, at(options.activityUrl));
  const contacts = internalClient("contact", CONTACT_INTERNAL, at(options.contactUrl));
  return {
    identity: internalClient("identity", IDENTITY_INTERNAL, at(options.identityUrl)),
    events,
    signups: internalClient("signup", SIGNUP_INTERNAL, at(options.signupUrl)),
    clock: options.clock,
    introductionWindowMs: options.introductionWindowMs,
    availableIntroductions: contacts.availableIntroductions,
    notificationTarget: targetResolver({
      event: events.notificationTarget,
      activity: activities.notificationTarget,
      contact: contacts.notificationTarget,
    }),
  };
}

function assemble(options: NotifyServiceOptions) {
  const sources = clients(options);
  const session = remoteSession(sources.identity);
  const { register, service } = createNotifyModule(options.db, session, options.origin, sources);
  const { app } = createApp([register]);
  const api = internalHandler(
    NOTIFY_INTERNAL,
    { summary: ({ user_id, event_id }) => service.summary(user_id, event_id) },
    internalGuard("notify", "api", options),
  );
  app.post("/internal/notify/:method", (c) => api(c.req.param("method"), c.req.raw));
  return { app, service, sources };
}

export function createNotifyServiceApp(options: NotifyServiceOptions) {
  return assemble(options).app;
}

async function main(env = process.env) {
  const required = requiredEnv(env);
  const options: NotifyServiceOptions = {
    db: createDb(required("DATABASE_URL")).db,
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    identityUrl: required("IDENTITY_SERVICE_URL"),
    eventUrl: required("EVENT_SERVICE_URL"),
    signupUrl: required("SIGNUP_SERVICE_URL"),
    activityUrl: required("ACTIVITY_SERVICE_URL"),
    contactUrl: required("CONTACT_SERVICE_URL"),
    introductionWindowMs: env.NOTIFY_INTRODUCTION_WINDOW_MS
      ? Number(env.NOTIFY_INTRODUCTION_WINDOW_MS)
      : undefined,
    ...serviceAuth(env, "notify"),
  };
  const { app, service, sources } = assemble(options);
  serveService({
    app,
    name: "notify",
    port: Number(env.NOTIFY_PORT ?? 4016),
    host: env.API_HOST,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
  });
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    const consumer = createNotifyConsumer(options.db, new Redis(required("REDIS_URL")), sources);
    onShutdown(runLoop("接收通知", notificationPoll(consumer), 2_000));
    onShutdown(runLoop("补发通知", service.flush, 1_000));
  }
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("notify/src/main.ts")) await main();
