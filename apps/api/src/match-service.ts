/**
 * 推荐服务的进程入口（13 第 3 节）。它**不连数据库**：成员、同意记录、活动和已发布的画像
 * 都经内部接口问 core，自己只用 Redis 存找人会话。所以它在任何情况下都碰不到联系方式。
 * 曝光计数还在内存里（09），只能跑一个实例。
 */
import { serve } from "@hono/node-server";
import {
  EVENT_INTERNAL,
  IDENTITY_INTERNAL,
  MATCH_INTERNAL,
  PROFILE_INTERNAL,
} from "@jiaoji/schema";
import { internalClient, internalHandler, requireInternalToken } from "@jiaoji/service-kit";
import { createApp } from "./app";
import { createMatchData } from "./match/member-data";
import { createMatchModule } from "./match/routes";
import { createMatchRuntime } from "./match/runtime";
import type { MatchService } from "./match/service";
import { createMatchApi } from "./match/tools";

export interface CoreConnection {
  /** core 的内网地址 */
  coreUrl: string;
  /** identity 单独部署时的内网地址；不填就问 core */
  identityUrl?: string;
  token: string;
  /** 画像单独部署时的地址；没填就问 core */
  profileUrl?: string;
  /** 活动单独部署时的地址；没填就问 core */
  eventUrl?: string;
  fetch?: typeof fetch;
}

export function coreSources(connection: CoreConnection) {
  const { coreUrl: url, identityUrl = url, token, fetch, profileUrl, eventUrl } = connection;
  return {
    identity: internalClient("identity", IDENTITY_INTERNAL, { url: identityUrl, token, fetch }),
    events: internalClient("event", EVENT_INTERNAL, { url: eventUrl || url, token, fetch }),
    profiles: internalClient("profile", PROFILE_INTERNAL, {
      url: profileUrl || url,
      token,
      fetch,
    }),
  };
}

export function createMatchServiceApp(options: CoreConnection & { service: MatchService }) {
  const { service, token } = options;
  const { identity } = coreSources(options);
  const authenticate = async (request: Request) => {
    const cookie = request.headers.get("Cookie") ?? "";
    return cookie ? (await identity.authenticate({ cookie })).user_id : null;
  };
  const { app } = createApp([createMatchModule(service, authenticate)]);
  const internal = internalHandler(MATCH_INTERNAL, createMatchApi(service), token);
  app.post("/internal/match/:method", (c) => internal(c.req.param("method"), c.req.raw));
  return app;
}

async function main(env = process.env) {
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`缺少 ${name}`);
    return value;
  };
  const core = {
    coreUrl: required("CORE_INTERNAL_URL"),
    identityUrl: env.IDENTITY_SERVICE_URL || undefined,
    token: requireInternalToken(env.INTERNAL_SERVICE_TOKEN),
    profileUrl: env.PROFILE_SERVICE_URL,
    eventUrl: env.EVENT_SERVICE_URL,
  };
  required("DEEPSEEK_API_KEY");
  required("REDIS_URL");
  const sources = coreSources(core);
  const runtime = await createMatchRuntime(env, undefined, {
    data: createMatchData(sources),
    resolveEvent: async ({ userId }) =>
      (await sources.events.matchEvent({ user_id: userId })).event_id ?? undefined,
    eventContext: async (eventId) => (await sources.events.context({ event_id: eventId })).context,
  });
  if (!runtime) throw new Error("推荐没有启动起来，检查配置");
  const app = createMatchServiceApp({ service: runtime.service, ...core });
  const port = Number(env.MATCH_PORT ?? 4005);
  serve({ fetch: app.fetch, port, hostname: env.API_HOST ?? "127.0.0.1" }, (info) => {
    console.info(`match 已启动：http://localhost:${info.port}`);
  });
}

if (process.argv[1]?.endsWith("match-service.ts")) await main();
