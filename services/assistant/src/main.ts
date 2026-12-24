/**
 * 助手服务的进程入口（17 第 3 节）：助手配置、能力授权，以及把获准的调用转给提供能力的服务。
 * 它只读写自己的表；认人问 identity，活动身份问 event。
 */
import { createDb, type Db } from "@jiaoji/db";
import {
  ASSISTANT_INTERNAL,
  EVENT_INTERNAL,
  IDENTITY_INTERNAL,
  TOOL_INTERNAL,
} from "@jiaoji/schema";
import { createApp, remoteSession, remoteTools, serveService } from "@jiaoji/server";
import { internalClient, internalHandler, requireInternalToken } from "@jiaoji/service-kit";
import { createAssistantModule, createAssistantService } from "./index";

export interface AssistantServiceOptions {
  db: Db;
  origin: string;
  /** core 的内网地址 */
  coreUrl: string;
  /** identity、event 单独部署时的内网地址；不填就问 core */
  identityUrl?: string;
  eventUrl?: string;
  /** 还有哪些服务提供 AI 工具（core 之外） */
  toolUrls?: string[];
  token: string;
  fetch?: typeof fetch;
}

export function createAssistantServiceApp(options: AssistantServiceOptions) {
  const { db, origin, coreUrl, token, fetch } = options;
  const at = (url: string | undefined) => ({ url: url || coreUrl, token, fetch });
  const identity = internalClient("identity", IDENTITY_INTERNAL, at(options.identityUrl));
  const service = createAssistantService(db, {
    events: internalClient("event", EVENT_INTERNAL, at(options.eventUrl)),
    tools: remoteTools(
      [coreUrl, ...(options.toolUrls ?? [])].map((url) =>
        internalClient("tools", TOOL_INTERNAL, at(url)),
      ),
    ),
  });
  const { app } = createApp([createAssistantModule(service, remoteSession(identity), origin)]);
  const internal = internalHandler(ASSISTANT_INTERNAL, service.api, token);
  app.post("/internal/assistant/:method", (c) => internal(c.req.param("method"), c.req.raw));
  return app;
}

function main(env = process.env) {
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`缺少 ${name}`);
    return value;
  };
  const app = createAssistantServiceApp({
    db: createDb(required("DATABASE_URL")).db,
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    coreUrl: required("CORE_INTERNAL_URL"),
    identityUrl: env.IDENTITY_SERVICE_URL,
    eventUrl: env.EVENT_SERVICE_URL,
    toolUrls: (env.TOOL_SERVICE_URLS ?? "")
      .split(",")
      .map((url) => url.trim())
      .filter(Boolean),
    token: requireInternalToken(env.INTERNAL_SERVICE_TOKEN),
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
