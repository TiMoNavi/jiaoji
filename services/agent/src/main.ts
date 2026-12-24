/**
 * 对话服务的进程入口（13 第 3 节）：对话、LibreChat 代理、给 LibreChat 的 /mcp 和用量。
 * 它只读写自己的表；认人问 identity，别的模块的 AI 工具经 /internal/tools 调用。
 * LibreChat 的 MCP 地址要指到这个进程（JIAOJI_MCP_AUTHORITY）。
 */
import { createDb, type Db } from "@jiaoji/db";
import {
  AGENT_INTERNAL,
  ASSISTANT_INTERNAL,
  IDENTITY_INTERNAL,
  TOOL_INTERNAL,
} from "@jiaoji/schema";
import {
  createConsumer,
  internalClient,
  internalHandler,
  requireInternalToken,
  onShutdown,
  runLoop,
} from "@jiaoji/service-kit";
import { Redis } from "ioredis";
import { createApp, serveService } from "@jiaoji/server";
import { createAgentRuntime } from "./index";
import { createAgentApi, eraseConversations } from "./public";
import { remoteTools } from "@jiaoji/server";

export interface AgentServiceOptions {
  db: Db;
  /** core 的内网地址 */
  coreUrl: string;
  /** identity 单独部署时的内网地址；不填就问 core */
  identityUrl?: string;
  /** 助手服务单独部署时的内网地址；不填就问 core */
  assistantUrl?: string;
  /** 还有哪些服务提供 AI 工具（core 之外） */
  toolUrls?: string[];
  token: string;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
}

export function identityClient({
  coreUrl,
  identityUrl: url = coreUrl,
  token,
  fetch,
}: AgentServiceOptions) {
  return internalClient("identity", IDENTITY_INTERNAL, { url, token, fetch });
}

export async function createAgentServiceApp(options: AgentServiceOptions) {
  const { db, token, env = process.env, fetch } = options;
  const identity = identityClient(options);
  const authenticate = async (request: Request) => {
    const cookie = request.headers.get("Cookie") ?? "";
    return cookie ? (await identity.authenticate({ cookie })).user_id : null;
  };
  const tools = remoteTools(
    [options.coreUrl, ...(options.toolUrls ?? [])].map((url) =>
      internalClient("tools", TOOL_INTERNAL, { url, token, fetch }),
    ),
  );
  const assistants = internalClient("assistant", ASSISTANT_INTERNAL, {
    url: options.assistantUrl || options.coreUrl,
    token,
    fetch,
  });
  const agent = await createAgentRuntime(db, authenticate, env, tools, assistants);
  if (!agent) {
    throw new Error(
      "对话服务缺配置：LIBRECHAT_URL、LIBRECHAT_API_KEY、LIBRECHAT_ECHO_AGENT_ID、MCP_SERVICE_KEY、REDIS_URL",
    );
  }
  const { app } = createApp([agent.register]);
  app.route("/mcp", agent.gateway);
  const internal = internalHandler(AGENT_INTERNAL, createAgentApi(db), token);
  app.post("/internal/agent/:method", (c) => internal(c.req.param("method"), c.req.raw));
  return { app, close: agent.close };
}

/** 注销删除里对话那一份，和 core 里同一个消费组名 */
export function createAgentEraser(options: AgentServiceOptions, redis: Redis) {
  const identity = identityClient(options);
  return createConsumer({
    db: options.db,
    redis,
    name: "agent-erase",
    handlers: {
      "account.deletion_requested": async ({ payload }, tx) => {
        const { deleting } = await identity.isDeleting({ user_id: payload.user_id });
        if (deleting) await eraseConversations(tx, payload.user_id);
      },
    },
  });
}

async function main(env = process.env) {
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`缺少 ${name}`);
    return value;
  };
  const options: AgentServiceOptions = {
    db: createDb(required("DATABASE_URL")).db,
    coreUrl: required("CORE_INTERNAL_URL"),
    identityUrl: env.IDENTITY_SERVICE_URL || undefined,
    assistantUrl: env.ASSISTANT_SERVICE_URL || undefined,
    toolUrls: (env.TOOL_SERVICE_URLS ?? "")
      .split(",")
      .map((url) => url.trim())
      .filter(Boolean),
    token: requireInternalToken(env.INTERNAL_SERVICE_TOKEN),
  };
  const { app } = await createAgentServiceApp(options);
  const port = Number(env.AGENT_PORT ?? 4006);
  serveService({
    app,
    name: "agent",
    port,
    host: env.API_HOST,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
  });
  if (env.EVENT_CONSUMERS_ENABLED === "1") {
    const consumer = createAgentEraser(options, new Redis(required("REDIS_URL")));
    await consumer.ensureGroup();
    onShutdown(runLoop("注销删除", () => consumer.poll(), 2_000));
  }
}

if (process.argv[1]?.endsWith("agent/src/main.ts")) await main();
