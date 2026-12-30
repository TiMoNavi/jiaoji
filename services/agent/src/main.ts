/** 对话进程装配 LibreChat、MCP 和本场助手。两个模块各自管理自己的表。 */
import { createAssistantModule, type AssistantService } from "@jiaoji/assistant";
import { createDb } from "@jiaoji/db";
import {
  AGENT_INTERNAL,
  EVENT_INTERNAL,
  ASSISTANT_INTERNAL,
  IDENTITY_INTERNAL,
  MATERIAL_INTERNAL,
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
import { AppError, createApp, remoteSession, serveService, requiredEnv } from "@jiaoji/server";
import { createDialogueServices, type DialogueOptions } from "./compose";
import { eventChatRoutes } from "./event-chat";
import { createAgentRuntime } from "./index";
import { draftRoutes } from "./drafts";
import { creationRoutes } from "./creation-draft";
import { retireCache } from "./retention/cache";
import { retention } from "./retention";
import { historyCheck } from "./retention/history";
import { createAgentApi, createConversations, eraseConversations } from "./public";
import { confirmAvatarTool } from "./interview-avatar";

export interface AgentServiceOptions extends DialogueOptions {
  origin: string;
  identityUrl: string;
  fileUrl: string;
  callers?: CallerHashes;
  env?: NodeJS.ProcessEnv;
}

export function identityClient({ identityUrl: url, token, fetch }: AgentServiceOptions) {
  return internalClient("identity", IDENTITY_INTERNAL, { url, token, fetch });
}

function localAvatar(options: AgentServiceOptions, identity: ReturnType<typeof identityClient>) {
  const { db, fileUrl: url, token, fetch } = options;
  const materials = internalClient("material", MATERIAL_INTERNAL, { url, token, fetch });
  return confirmAvatarTool(createConversations(db), async (user_id, id) => {
    if ((await identity.isDeleting({ user_id })).deleting)
      throw new AppError("forbidden", "账号正在注销，无法预览照片");
    return materials.avatarImage({ user_id, id });
  });
}

function internalRoutes(
  app: ReturnType<typeof createApp>["app"],
  options: AgentServiceOptions,
  assistant: AssistantService,
) {
  const internal = internalHandler(
    AGENT_INTERNAL,
    createAgentApi(options.db),
    internalGuard("agent", "api", options),
  );
  const home = internalHandler(
    { matchEnabled: ASSISTANT_INTERNAL.matchEnabled },
    { matchEnabled: assistant.api.matchEnabled },
    internalGuard("assistant", "api", options),
  );
  app.post("/internal/agent/find", (c) => internal("find", c.req.raw));
  app.post("/internal/assistant/matchEnabled", (c) => home("matchEnabled", c.req.raw));
}

export async function createAgentServiceApp(options: AgentServiceOptions) {
  const { db, env = process.env } = options;
  const identity = identityClient(options);
  const authenticate = remoteSession(identity);
  const avatar = localAvatar(options, identity);
  const services = createDialogueServices(options);
  const { tools, assistant, matches, profiles, events } = services;
  const provided = async () =>
    (await tools()).filter((tool) => tool.definition.name !== avatar.definition.name);
  const agent = await createAgentRuntime(
    db,
    authenticate,
    env,
    async () => [avatar, ...(await provided())],
    assistant.api,
    matches,
    profiles,
  );
  if (!agent) {
    throw new Error(
      "对话服务缺配置：LIBRECHAT_URL、LIBRECHAT_API_KEY、LIBRECHAT_ECHO_AGENT_ID、MCP_SERVICE_KEY、REDIS_URL",
    );
  }
  const shared = { authenticate, profiles, env, fetch: options.fetch, redis: agent.redis };
  const drafts = draftRoutes({ ...shared, matches });
  const creation = creationRoutes({
    ...shared,
    activities: services.activities,
    signups: services.signups,
    origin: options.origin,
  });
  const settings = createAssistantModule(assistant, authenticate, options.origin);
  const chats = eventChatRoutes(createConversations(db), events, authenticate, options.origin);
  const { app } = createApp([agent.register, drafts, creation, settings, chats]);
  app.route("/mcp", agent.gateway);
  internalRoutes(app, options, assistant);
  return { app, close: agent.close };
}

/** 注销删除里对话那一份，保留原消费组和去重记录 */
export function createAgentEraser(
  options: AgentServiceOptions,
  redis: Redis,
  clock = () => new Date(),
) {
  const identity = identityClient(options);
  const { db, eventUrl: url, fetch, token, callers } = options;
  const events = callers
    ? internalClient("event", EVENT_INTERNAL, { url, fetch, token })
    : undefined;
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
  return { ...consumer, sweep: cleanup.sweep, backfill };
}

async function main(env = process.env) {
  const required = requiredEnv(env);
  const options: AgentServiceOptions = {
    db: createDb(required("DATABASE_URL")).db,
    identityUrl: required("IDENTITY_SERVICE_URL"),
    eventUrl: required("EVENT_SERVICE_URL"),
    fileUrl: required("FILE_SERVICE_URL"),
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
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
  const { app, close } = await createAgentServiceApp(options);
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
  onShutdown(close);
  onShutdown(() => redis.disconnect());
}

if (process.argv[1]?.endsWith("agent/src/main.ts")) await main();
