/**
 * 助手服务的进程入口（17 第 3 节）：助手配置、能力授权，以及把获准的调用转给提供能力的服务。
 * 它只读写自己的表；认人问 identity，活动身份问 signup，板块与画像发布状态分别问 activity 与 profile。
 */
import { createDb, type Db } from "@jiaoji/db";
import {
  ACTIVITY_INTERNAL,
  ASSISTANT_INTERNAL,
  PROFILE_INTERNAL,
  SIGNUP_INTERNAL,
  IDENTITY_INTERNAL,
  TOOL_INTERNAL,
} from "@jiaoji/schema";
import { createApp, remoteSession, remoteTools, serveService, requiredEnv } from "@jiaoji/server";
import {
  internalClient,
  internalHandler,
  internalGuard,
  serviceAuth,
  type CallerHashes,
} from "@jiaoji/service-kit";
import { createAssistantModule, createAssistantService } from "./index";

export interface AssistantServiceOptions {
  db: Db;
  origin: string;
  identityUrl: string;
  signupUrl: string;
  activityUrl: string;
  profileUrl: string;
  /** 提供 AI 工具的服务 */
  toolUrls: string[];
  token: string;
  callers?: CallerHashes;
  fetch?: typeof fetch;
}

export function createAssistantServiceApp(options: AssistantServiceOptions) {
  const { db, origin, token, fetch } = options;
  const at = (url: string) => ({ url, token, fetch });
  const identity = internalClient("identity", IDENTITY_INTERNAL, at(options.identityUrl));
  const service = createAssistantService(db, {
    signups: internalClient("signup", SIGNUP_INTERNAL, at(options.signupUrl)),
    activities: internalClient("activity", ACTIVITY_INTERNAL, at(options.activityUrl)),
    profiles: internalClient("profile", PROFILE_INTERNAL, at(options.profileUrl)),
    tools: remoteTools(
      options.toolUrls.map((url) => internalClient("tools", TOOL_INTERNAL, at(url))),
    ),
  });
  const { app } = createApp([createAssistantModule(service, remoteSession(identity), origin)]);
  const internal = internalHandler(
    ASSISTANT_INTERNAL,
    service.api,
    internalGuard("assistant", "api", options),
  );
  app.post("/internal/assistant/:method", (c) => internal(c.req.param("method"), c.req.raw));
  return app;
}

function main(env = process.env) {
  const required = requiredEnv(env);
  const app = createAssistantServiceApp({
    db: createDb(required("DATABASE_URL")).db,
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    identityUrl: required("IDENTITY_SERVICE_URL"),
    signupUrl: required("SIGNUP_SERVICE_URL"),
    activityUrl: required("ACTIVITY_SERVICE_URL"),
    profileUrl: required("PROFILE_SERVICE_URL"),
    toolUrls: required("TOOL_SERVICE_URLS")
      .split(",")
      .map((url) => url.trim())
      .filter(Boolean),
    ...serviceAuth(env, "assistant"),
  });
  serveService({
    app,
    name: "assistant",
    port: Number(env.ASSISTANT_PORT ?? 4009),
    host: env.API_HOST,
    databaseUrl: env.DATABASE_URL,
  });
}

if (process.argv[1]?.endsWith("assistant/src/main.ts")) main();
