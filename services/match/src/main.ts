/** 本场需要由 match 单独持久化。成员、账号、活动和画像通过各自的内部接口读取。 */
import { createDb, type Db } from "@jiaoji/db";
import {
  ACTIVITY_INTERNAL,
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
import { createMatchData } from "./member-data";
import { startNeedsCleanup } from "./needs/retention";
import { createNeedsModule } from "./needs/routes";
import { createNeedsService } from "./needs/service";
import { createMatchModule } from "./routes";
import { createMatchRuntime } from "./runtime";
import type { MatchService } from "./service";
import { createMatchTools } from "./tools";

export interface Connections {
  identityUrl: string;
  eventUrl: string;
  signupUrl: string;
  activityUrl: string;
  profileUrl: string;
  token: string;
  callers?: CallerHashes;
  fetch?: typeof fetch;
}

/** 推荐及本场需要使用的外部服务 */
export function remoteSources(connection: Connections) {
  const { token, fetch } = connection;
  const at = (url: string) => ({ url, token, fetch });
  return {
    identity: internalClient("identity", IDENTITY_INTERNAL, at(connection.identityUrl)),
    events: internalClient("event", EVENT_INTERNAL, at(connection.eventUrl)),
    signups: internalClient("signup", SIGNUP_INTERNAL, at(connection.signupUrl)),
    activities: internalClient("activity", ACTIVITY_INTERNAL, at(connection.activityUrl)),
    profiles: internalClient("profile", PROFILE_INTERNAL, at(connection.profileUrl)),
  };
}

type NeedsOptions = { db: Db; origin: string; clock?: () => Date } | { db?: never };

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
    const needs = createNeedsService(options.db, sources, options.clock);
    modules.push(createNeedsModule(needs, authenticate, options.origin));
  }
  const { app } = createApp(modules);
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
    signupUrl: required("SIGNUP_SERVICE_URL"),
    activityUrl: required("ACTIVITY_SERVICE_URL"),
    profileUrl: required("PROFILE_SERVICE_URL"),
    ...serviceAuth(env, "match"),
  };
}

async function main(env = process.env) {
  const required = requiredEnv(env);
  const connections = connectionsFrom(env);
  required("DEEPSEEK_API_KEY");
  const redisUrl = required("REDIS_URL");
  const origin = new URL(required("AUTH_PUBLIC_ORIGIN")).origin;
  const { db, client } = createDb(required("DATABASE_URL"));
  const sources = remoteSources(connections);
  const runtime = await createMatchRuntime(env, undefined, {
    data: createMatchData(sources),
    resolveEvent: async ({ userId }) =>
      (await sources.signups.matchEvent({ user_id: userId })).event_id ?? undefined,
    eventContext: async (eventId) => (await sources.events.context({ event_id: eventId })).context,
  });
  if (!runtime) throw new Error("推荐没有启动起来，检查配置");
  const app = createMatchServiceApp({ service: runtime.service, ...connections, db, origin });
  const port = Number(env.MATCH_PORT ?? 4005);
  serveService({
    app,
    name: "match",
    port,
    host: env.API_HOST,
    redisUrl,
    databaseUrl: env.DATABASE_URL,
  });
  if (env.EVENT_CONSUMERS_ENABLED === "1") await startNeedsCleanup(db, sources, redisUrl);
  onShutdown(() => client.end());
}

if (process.argv[1]?.endsWith("match/src/main.ts")) await main();
