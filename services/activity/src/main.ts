/**
 * 活动板块服务的进程入口（18 第 7 节）：日程、签到、组队、项目、比赛、打卡、抽奖和它们的 AI 工具。
 * 身份与入场问 signup，活动时间问 event，画像只向 profile 核对是否发布。
 */
import { createDb, type Db } from "@jiaoji/db";
import {
  ACTIVITY_INTERNAL,
  EVENT_INTERNAL,
  SIGNUP_INTERNAL,
  FILE_INTERNAL,
  IDENTITY_INTERNAL,
  PROFILE_INTERNAL,
  TOOL_INTERNAL,
} from "@jiaoji/schema";
import {
  createConsumer,
  internalClient,
  internalHandler,
  onShutdown,
  internalGuard,
  runLoop,
  serviceAuth,
  type CallerHashes,
  type ServiceName,
} from "@jiaoji/service-kit";
import {
  cardReader,
  createApp,
  createToolApi,
  remoteSession,
  serveService,
  requiredEnv,
} from "@jiaoji/server";
import { Redis } from "ioredis";
import { createActivityModule } from "./index";
import { expireFeedback } from "./feedback";
import { createActivityApi, eraseActivityData, removeEventActivities } from "./public";

export interface ActivityServiceOptions {
  db: Db;
  origin: string;
  identityUrl: string;
  eventUrl: string;
  signupUrl: string;
  profileUrl: string;
  fileUrl?: string;
  token: string;
  callers?: CallerHashes;
  clock?: () => Date;
  fetch?: typeof fetch;
}

function clients({
  identityUrl,
  eventUrl,
  signupUrl,
  profileUrl,
  fileUrl,
  token,
  fetch,
}: ActivityServiceOptions) {
  return {
    identity: internalClient("identity", IDENTITY_INTERNAL, { url: identityUrl, token, fetch }),
    events: internalClient("event", EVENT_INTERNAL, { url: eventUrl, token, fetch }),
    signups: internalClient("signup", SIGNUP_INTERNAL, { url: signupUrl, token, fetch }),
    profiles: internalClient("profile", PROFILE_INTERNAL, { url: profileUrl, token, fetch }),
    files: fileUrl
      ? internalClient("file", FILE_INTERNAL, { url: fileUrl, token, fetch })
      : undefined,
  };
}

const sourceOf = {
  applyPreset: "event",
  presetStatus: "event",
  copyConfiguration: "event",
  notificationTarget: "notify",
  enabledKinds: "assistant",
  report: "api",
  home: "api",
  attendance: "match",
  cards: "match",
  teamContext: "match",
  pool: "match",
  projects: "match",
} as const satisfies Record<keyof typeof ACTIVITY_INTERNAL, ServiceName>;

/** 工具与业务接口分开验证。服务级许可不能直接用于读取签到集合、反馈或其他板块。 */
export function activityCallers(method: string, callers: CallerHashes): CallerHashes {
  if (!Object.hasOwn(sourceOf, method)) return {};
  const owner = sourceOf[method as keyof typeof sourceOf];
  return Object.fromEntries(Object.entries(callers).filter(([name]) => name === owner));
}

function activityInternal(
  options: ActivityServiceOptions,
  api: ReturnType<typeof createActivityApi>,
) {
  return (method: string, request: Request) => {
    const callers = options.callers && activityCallers(method, options.callers);
    const guard = internalGuard("activity", "api", { token: options.token, callers });
    return internalHandler(ACTIVITY_INTERNAL, api, guard)(method, request);
  };
}

export function createFeedbackSweep(options: ActivityServiceOptions) {
  const { db, clock = () => new Date() } = options;
  const { events } = clients(options);
  return () => expireFeedback({ db, events, clock });
}

export function createActivityServiceApp(options: ActivityServiceOptions) {
  const { db, origin, clock } = options;
  const { identity, events, signups, profiles, files } = clients(options);
  const activity = createActivityModule(db, remoteSession(identity), origin, {
    clock,
    events,
    signups,
    files,
    cards: cardReader(identity),
  });
  const { app } = createApp([activity.register]);
  const api = activityInternal(
    options,
    createActivityApi(db, signups, activity.report, events, profiles, clock),
  );
  app.post("/internal/activity/:method", (c) => api(c.req.param("method"), c.req.raw));
  const tools = internalHandler(
    TOOL_INTERNAL,
    createToolApi(activity.tools),
    internalGuard("activity", "tools", options),
  );
  app.post("/internal/tools/:method", (c) => tools(c.req.param("method"), c.req.raw));
  return app;
}

/** 账号注销和草稿活动删除时清掉本服务的数据。消费组名和 core 里的一致 */
export function createActivityCleaner(options: ActivityServiceOptions, redis: Redis) {
  const { identity } = clients(options);
  return createConsumer({
    db: options.db,
    redis,
    name: "activity-erase",
    handlers: {
      "account.deletion_requested": async ({ payload }, tx) => {
        const { deleting } = await identity.isDeleting({ user_id: payload.user_id });
        if (deleting) await eraseActivityData(tx, payload.user_id);
      },
      "event.deleted": async ({ payload }, tx) => {
        await removeEventActivities(tx, payload.event_id);
      },
    },
  });
}

async function main(env = process.env) {
  const required = requiredEnv(env);
  const options: ActivityServiceOptions = {
    db: createDb(required("DATABASE_URL")).db,
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    identityUrl: required("IDENTITY_SERVICE_URL"),
    eventUrl: required("EVENT_SERVICE_URL"),
    signupUrl: required("SIGNUP_SERVICE_URL"),
    profileUrl: required("PROFILE_SERVICE_URL"),
    fileUrl: required("FILE_SERVICE_URL"),
    ...serviceAuth(env, "activity"),
  };
  serveService({
    app: createActivityServiceApp(options),
    name: "activity",
    port: Number(env.ACTIVITY_PORT ?? 4010),
    host: env.API_HOST,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
  });
  onShutdown(runLoop("清理过期活动评价", createFeedbackSweep(options), 3_600_000));
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    const consumer = createActivityCleaner(options, new Redis(required("REDIS_URL")));
    await consumer.ensureGroup();
    onShutdown(runLoop("活动数据清理", () => consumer.poll(), 2_000));
  }
}

if (process.argv[1]?.endsWith("activity/src/main.ts")) await main();
