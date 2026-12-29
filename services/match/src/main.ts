/** 本场需要由 match 单独持久化。成员、账号、活动和画像通过各自的内部接口读取。 */
import { createDb, type Db } from "@jiaoji/db";
import {
  ACTIVITY_INTERNAL,
  ACTIVITY_PUBLICATION,
  CONTACT_EXCHANGE,
  MATCH_INTERNAL,
  ROSTER_INTERNAL,
  EVENT_INTERNAL,
  SIGNUP_INTERNAL,
  IDENTITY_INTERNAL,
  TOOL_INTERNAL,
  PROFILE_INTERNAL,
} from "@jiaoji/schema";
import {
  internalClient,
  internalHandler,
  internalGuard,
  onShutdown,
  serviceAuth,
  type CallerHashes,
} from "@jiaoji/service-kit";
import { createApp, createToolApi, serveService, requiredEnv } from "@jiaoji/server";
import { Redis } from "ioredis";
import { assembleMatch, type MatchAssembly } from "./assembly";
import { createDeepseekClient } from "./llm";
import { createDiscoveryModule } from "./discovery/routes";
import { exposureSettings } from "./exposure/settings";
import { createExposureModule } from "./exposure/routes";
import { createFeedbackModule } from "./feedback/routes";
import { createNeedsModule } from "./needs/routes";
import { createNeedsService } from "./needs/service";
import { createMatchModule } from "./routes";
import type { MatchService } from "./service";
import { createMatchTools } from "./tools";
import { checkMatchDatabase, checkMatchEnvironment } from "./isolation";

export interface Connections {
  identityUrl: string;
  eventUrl: string;
  profileUrl: string;
  contactUrl: string;
  token: string;
  callers?: CallerHashes;
  fetch?: typeof fetch;
}

/** 推荐及本场需要使用的外部服务 */
export function remoteSources(connection: Connections) {
  const { token, fetch } = connection;
  const { pendingIntroductions, incomingSource, meetingSource } = CONTACT_EXCHANGE;
  const at = (url: string) => ({ url, token, fetch });
  return {
    identity: internalClient("identity", IDENTITY_INTERNAL, at(connection.identityUrl)),
    events: internalClient("event", EVENT_INTERNAL, at(connection.eventUrl)),
    signups: internalClient("signup", SIGNUP_INTERNAL, at(connection.eventUrl)),
    activities: internalClient(
      "activity",
      { ...ACTIVITY_INTERNAL, ...ACTIVITY_PUBLICATION },
      at(connection.eventUrl),
    ),
    contact: internalClient(
      "contact",
      { pendingIntroductions, incomingSource, meetingSource },
      at(connection.contactUrl),
    ),
    rosters: internalClient("roster", ROSTER_INTERNAL, at(connection.eventUrl)),
    profiles: internalClient("profile", PROFILE_INTERNAL, at(connection.profileUrl)),
  };
}

type NeedsOptions =
  | { db: Db; origin: string; clock?: () => Date; features?: MatchAssembly }
  | { db?: never; features?: never };

export function createMatchServiceApp(
  options: Connections & { service: MatchService } & NeedsOptions,
) {
  const { service } = options;
  const sources = remoteSources(options);
  const { identity } = sources;
  const authenticate = async (request: Request) => {
    const cookie = request.headers.get("Cookie") ?? "";
    return cookie ? (await identity.authenticate({ cookie })).user_id : null;
  };
  const modules = [createMatchModule(service, authenticate)];
  if (options.db) {
    const needs = options.features?.needs ?? createNeedsService(options.db, sources, options.clock);
    modules.push(createNeedsModule(needs, authenticate, options.origin));
    if (options.features) {
      const { limits, feedback, discovery, policy } = options.features;
      modules.push(
        createDiscoveryModule(discovery, authenticate, options.origin),
        createFeedbackModule(feedback, authenticate, options.origin),
        createExposureModule(limits, authenticate, options.origin, () => +policy.clock()),
      );
    }
  }
  const { app } = createApp(modules);
  if (options.features) {
    // 旧共享凭据不能证明是助手、入口还是报表服务。
    const guard = options.callers ? internalGuard("match", "api", options) : () => false;
    const handle = internalHandler(MATCH_INTERNAL, options.features.internal, guard);
    app.post("/internal/match/:method", (c) => handle(c.req.param("method"), c.req.raw));
  }
  // AI 工具和其他服务一样从 /internal/tools 提供
  const tools = internalHandler(
    TOOL_INTERNAL,
    createToolApi(createMatchTools(service)),
    internalGuard("match", "tools", options),
  );
  app.post("/internal/tools/:method", (c) => tools(c.req.param("method"), c.req.raw));
  return app;
}

function connectionsFrom(env: NodeJS.ProcessEnv) {
  const required = requiredEnv(env);
  return {
    identityUrl: required("IDENTITY_SERVICE_URL"),
    eventUrl: required("EVENT_SERVICE_URL"),
    profileUrl: required("PROFILE_SERVICE_URL"),
    contactUrl: required("CONTACT_SERVICE_URL"),
    ...serviceAuth(env, "match"),
  };
}

async function matchDatabase(url: string) {
  let connection: ReturnType<typeof createDb>;
  try {
    connection = createDb(url);
  } catch {
    throw new Error("无法创建找人数据库连接，请检查服务配置");
  }
  try {
    await checkMatchDatabase(connection.db);
    return connection;
  } catch (error) {
    await connection.client.end().catch(() => console.warn("找人数据库连接未正常关闭"));
    throw error;
  }
}

async function main(env = process.env) {
  checkMatchEnvironment(env);
  const required = requiredEnv(env);
  const connections = connectionsFrom(env);
  const exposure = exposureSettings(env);
  const apiKey = required("DEEPSEEK_API_KEY");
  const redisUrl = required("REDIS_URL");
  const origin = new URL(required("AUTH_PUBLIC_ORIGIN")).origin;
  const { db, client } = await matchDatabase(required("DATABASE_URL"));
  const sources = remoteSources(connections);
  const redis = new Redis(redisUrl, {
    commandTimeout: 6000,
    maxRetriesPerRequest: 1,
    connectTimeout: 5000,
  });
  redis.on("error", () => console.warn("推荐存储暂时不可用"));
  const chat = createDeepseekClient({ apiKey, baseUrl: env.DEEPSEEK_BASE_URL });
  const features = assembleMatch({ db, redis, sources, chat, exposure });
  const app = createMatchServiceApp({
    service: features.service,
    ...connections,
    db,
    origin,
    features,
  });
  const port = Number(env.MATCH_PORT ?? 4005);
  serveService({
    app,
    name: "match",
    port,
    host: env.API_HOST,
    redisUrl,
    databaseUrl: env.DATABASE_URL,
  });
  if (env.EVENT_CONSUMERS_ENABLED === "1") features.start();
  onShutdown(() => redis.disconnect());
  onShutdown(() => client.end());
}

if (process.argv[1]?.endsWith("match/src/main.ts")) await main();
