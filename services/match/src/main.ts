/**
 * 推荐服务的进程入口（13 第 3 节）。它**不连数据库**：成员、同意记录、活动和已发布的画像
 * 都经内部接口问对应的服务，自己只用 Redis 存找人会话。所以它在任何情况下都碰不到联系方式。
 * 会话和曝光计数都在 Redis 里，可以多开实例。
 */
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
  serviceAuth,
  type CallerHashes,
} from "@jiaoji/service-kit";
import { createApp, createToolApi, serveService, requiredEnv } from "@jiaoji/server";
import { createMatchData } from "./member-data";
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

/** 推荐要用的四个服务 */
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

export function createMatchServiceApp(options: Connections & { service: MatchService }) {
  const { service } = options;
  const { identity } = remoteSources(options);
  const authenticate = async (request: Request) => {
    const cookie = request.headers.get("Cookie") ?? "";
    return cookie ? (await identity.authenticate({ cookie })).user_id : null;
  };
  const { app } = createApp([createMatchModule(service, authenticate)]);
  // AI 工具和其他服务一样从 /internal/tools 提供
  const tools = internalHandler(
    TOOL_INTERNAL,
    createToolApi(createMatchTools(service)),
    internalGuard("match", "tools", options),
  );
  app.post("/internal/tools/:method", (c) => tools(c.req.param("method"), c.req.raw));
  return app;
}

async function main(env = process.env) {
  const required = requiredEnv(env);
  const connections = {
    identityUrl: required("IDENTITY_SERVICE_URL"),
    eventUrl: required("EVENT_SERVICE_URL"),
    signupUrl: required("SIGNUP_SERVICE_URL"),
    activityUrl: required("ACTIVITY_SERVICE_URL"),
    profileUrl: required("PROFILE_SERVICE_URL"),
    ...serviceAuth(env, "match"),
  };
  required("DEEPSEEK_API_KEY");
  required("REDIS_URL");
  const sources = remoteSources(connections);
  const runtime = await createMatchRuntime(env, undefined, {
    data: createMatchData(sources),
    resolveEvent: async ({ userId }) =>
      (await sources.signups.matchEvent({ user_id: userId })).event_id ?? undefined,
    eventContext: async (eventId) => (await sources.events.context({ event_id: eventId })).context,
  });
  if (!runtime) throw new Error("推荐没有启动起来，检查配置");
  const app = createMatchServiceApp({ service: runtime.service, ...connections });
  const port = Number(env.MATCH_PORT ?? 4005);
  serveService({
    app,
    name: "match",
    port,
    host: env.API_HOST,
    redisUrl: env.REDIS_URL,
  });
}

if (process.argv[1]?.endsWith("match/src/main.ts")) await main();
