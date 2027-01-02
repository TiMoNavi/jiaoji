/**
 * 对话服务的进程入口（13 第 3 节）：对话、LibreChat 代理、给 LibreChat 的 /mcp 和用量。
 * 它只读写自己的表；认人问 identity，别的模块的 AI 工具经 /internal/tools 调用。
 * LibreChat 的 MCP 地址要指到这个进程（JIAOJI_MCP_AUTHORITY）。
 */
import { createDb, type Db } from "@jiaoji/db";
import {
  AGENT_INTERNAL,
  EVENT_INTERNAL,
  ASSISTANT_INTERNAL,
  IDENTITY_INTERNAL,
  MATCH_INTERNAL,
  PROFILE_INTERNAL,
  TOOL_INTERNAL,
} from "@jiaoji/schema";
import {
  createConsumer,
  internalClient,
  internalHandler,
  internalGuard,
  onShutdown,
  runLoop,
  serviceAuth,
  type CallerHashes,
} from "@jiaoji/service-kit";
import { Redis } from "ioredis";
import { AppError, createApp, serveService, requiredEnv } from "@jiaoji/server";
import { createAgentRuntime } from "./index";
import { draftRoutes } from "./drafts";
import { retireCache } from "./retention/cache";
import { retention } from "./retention";
import { historyCheck } from "./retention/history";
import { createAgentApi, eraseConversations } from "./public";
import { remoteTools } from "@jiaoji/server";

export interface AgentServiceOptions {
  db: Db;
  identityUrl: string;
  eventUrl?: string;
  assistantUrl: string;
  matchUrl?: string;
  profileUrl?: string;
  /** 提供 AI 工具的进程（含 core：访谈里确认头像的工具在那里） */
  toolUrls: string[];
  token: string;
  callers?: CallerHashes;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
}

export function identityClient({ identityUrl: url, token, fetch }: AgentServiceOptions) {
  return internalClient("identity", IDENTITY_INTERNAL, { url, token, fetch });
}

async function unconfigured() {
  throw new AppError("unavailable", "缺少对话清理配置，暂时无法解绑活动");
}

function authenticateUser(options: AgentServiceOptions) {
  const identity = identityClient(options);
  return async (request: Request) => {
    const cookie = request.headers.get("Cookie") ?? "";
    return cookie ? (await identity.authenticate({ cookie })).user_id : null;
  };
}

function runtimeServices(options: AgentServiceOptions) {
  const { token, fetch } = options;
  const tools = remoteTools(
    options.toolUrls.map((url) => internalClient("tools", TOOL_INTERNAL, { url, token, fetch })),
  );
  const assistants = internalClient("assistant", ASSISTANT_INTERNAL, {
    url: options.assistantUrl,
    token,
    fetch,
  });
  const matches = options.matchUrl
    ? internalClient("match", MATCH_INTERNAL, { url: options.matchUrl, token, fetch })
    : undefined;
  const profiles = options.profileUrl
    ? internalClient("profile", PROFILE_INTERNAL, { url: options.profileUrl, token, fetch })
    : undefined;
  return { tools, assistants, matches, profiles };
}

export async function createAgentServiceApp(
  options: AgentServiceOptions,
  eraser?: Pick<ReturnType<typeof createAgentEraser>, "unbind">,
) {
  const { db, env = process.env } = options;
  const authenticate = authenticateUser(options);
  const { tools, assistants, matches, profiles } = runtimeServices(options);
  const agent = await createAgentRuntime(
    db,
    authenticate,
    env,
    tools,
    assistants,
    matches,
    profiles,
  );
  if (!agent) {
    throw new Error(
      "对话服务缺配置：LIBRECHAT_URL、LIBRECHAT_API_KEY、LIBRECHAT_ECHO_AGENT_ID、MCP_SERVICE_KEY、REDIS_URL",
    );
  }
  const drafts = draftRoutes({
    authenticate,
    matches,
    profiles,
    env,
    fetch: options.fetch,
    redis: agent.redis,
  });
  const { app } = createApp([agent.register, drafts]);
  app.route("/mcp", agent.gateway);
  const internal = internalHandler(
    AGENT_INTERNAL,
    createAgentApi(db, options.callers ? (eraser?.unbind ?? unconfigured) : undefined),
    internalGuard("agent", "api", options),
  );
  app.post("/internal/agent/:method", (c) => internal(c.req.param("method"), c.req.raw));
  return { app, close: agent.close };
}

/** 注销删除里对话那一份，和 core 里同一个消费组名 */
export function createAgentEraser(
  options: AgentServiceOptions,
  redis: Redis,
  clock = () => new Date(),
) {
  const identity = identityClient(options);
  const { db, eventUrl: url, fetch, token, callers } = options;
  const events =
    callers && url ? internalClient("event", EVENT_INTERNAL, { url, fetch, token }) : undefined;
  const retire = retireCache(redis);
  const cleanup = retention({ db, events, clock, retire });
  const consumer = createConsumer({
    db,
    redis,
    name: "agent-erase",
    handlers: {
      "account.deletion_requested": async ({ payload }, tx) => {
        const { deleting } = await identity.isDeleting({ user_id: payload.user_id });
        if (deleting) await eraseConversations(tx, payload.user_id, retire, !!callers);
      },
      "event.deleted": async ({ payload }, tx) => {
        if (callers) await cleanup.deleted(tx, payload.event_id);
      },
    },
  });
  const backfill = callers ? historyCheck({ db, identity, retire }, clock) : async () => 0;
  return { ...consumer, sweep: cleanup.sweep, unbind: cleanup.unbind, backfill };
}

async function main(env = process.env) {
  const required = requiredEnv(env);
  const options: AgentServiceOptions = {
    db: createDb(required("DATABASE_URL")).db,
    identityUrl: required("IDENTITY_SERVICE_URL"),
    eventUrl: required("EVENT_SERVICE_URL"),
    assistantUrl: required("ASSISTANT_SERVICE_URL"),
    matchUrl: required("MATCH_SERVICE_URL"),
    profileUrl: required("PROFILE_SERVICE_URL"),
    toolUrls: required("TOOL_SERVICE_URLS")
      .split(",")
      .map((url) => url.trim())
      .filter(Boolean),
    ...serviceAuth(env, "agent"),
  };
  const redis = new Redis(required("REDIS_URL"), { commandTimeout: 5000 });
  const consumer = createAgentEraser(options, redis);
  const { app } = await createAgentServiceApp(options, consumer);
  onShutdown(async () => {
    redis.disconnect();
  });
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
    await consumer.ensureGroup();
    onShutdown(runLoop("注销删除", () => consumer.poll(), 2_000));
    onShutdown(runLoop("清理到期找人对话", consumer.sweep, 300_000));
    onShutdown(runLoop("清理历史注销关联", consumer.backfill, 300_000));
  }
}

if (process.argv[1]?.endsWith("agent/src/main.ts")) await main();
