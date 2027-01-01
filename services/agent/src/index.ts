import { createReviewer } from "./drafts/review";
import { Uuid } from "@jiaoji/schema";
import type { Db } from "@jiaoji/db";
import { createClient } from "redis";
import { createUiTools } from "./ui";
import { sameSecret } from "@jiaoji/server";
import { createGateway, type AssistantApi } from "./gateway";
import type { ToolSource } from "@jiaoji/server";
import { createLibreChat } from "./librechat";
import { createLibreChatAgents } from "./librechat-agents";
import { createAgentStore, createRuntimeAgents } from "./store";
import { conversationRoutes, type Authenticate } from "./conversations";
import type { ProfileSelection } from "./interview-materials";
import type { MatchReview } from "./people-check";
import type { TurnRuntime } from "./turn";

export type { Authenticate } from "./conversations";

function runtimeConfig(env: NodeJS.ProcessEnv) {
  const { LIBRECHAT_URL, LIBRECHAT_API_KEY, LIBRECHAT_ECHO_AGENT_ID, MCP_SERVICE_KEY, REDIS_URL } =
    env;
  if (
    !LIBRECHAT_URL ||
    !LIBRECHAT_API_KEY ||
    !LIBRECHAT_ECHO_AGENT_ID ||
    !MCP_SERVICE_KEY ||
    !REDIS_URL
  ) {
    return undefined;
  }
  return { LIBRECHAT_URL, LIBRECHAT_API_KEY, LIBRECHAT_ECHO_AGENT_ID, MCP_SERVICE_KEY, REDIS_URL };
}

function identifyDeveloper(env: NodeJS.ProcessEnv): Authenticate {
  const devUserId = Uuid.safeParse(env.JIAOJI_AGENT_DEV_USER_ID);
  return async (request) => {
    if (env.NODE_ENV === "production" || !devUserId.success || !env.JIAOJI_AGENT_DEV_TOKEN)
      return null;
    return sameSecret(
      request.headers.get("authorization") ?? undefined,
      `Bearer ${env.JIAOJI_AGENT_DEV_TOKEN}`,
    )
      ? devUserId.data
      : null;
  };
}

async function connectRedis(REDIS_URL: string) {
  const redis = createClient({
    url: REDIS_URL,
    disableOfflineQueue: true,
    socket: {
      connectTimeout: 5000,
      reconnectStrategy: (attempt) => (attempt < 5 ? 500 : false),
    },
  });
  redis.on("error", () => console.warn("Agent Redis 暂不可用"));
  await redis.connect();
  return redis;
}

function assistantAgents(db: Db, env: NodeJS.ProcessEnv, LIBRECHAT_URL: string) {
  const { LIBRECHAT_SERVICE_EMAIL: email, LIBRECHAT_SERVICE_PASSWORD: password } = env;
  return email && password
    ? createLibreChatAgents({
        baseUrl: LIBRECHAT_URL,
        email,
        password,
        store: createRuntimeAgents(db),
        provider: env.LIBRECHAT_AGENT_PROVIDER || undefined,
        model: env.LIBRECHAT_AGENT_MODEL || undefined,
      })
    : undefined;
}

function selectAgent(
  env: NodeJS.ProcessEnv,
  LIBRECHAT_ECHO_AGENT_ID: string,
  ownAgents: ReturnType<typeof assistantAgents>,
): TurnRuntime["agentOf"] {
  // 活动问答优先用专门的助手，模块未配置时使用默认助手。
  const agentFor = (module: string | undefined, eventFacts = false) =>
    ((module === "people" || module === "activity") &&
      eventFacts &&
      env.LIBRECHAT_EVENT_FACT_AGENT_ID) ||
    (module === "event" && env.LIBRECHAT_EVENT_AGENT_ID) ||
    (module === "profile" && env.LIBRECHAT_PROFILE_AGENT_ID) ||
    ((module === "people" || module === "activity") && env.LIBRECHAT_PEOPLE_AGENT_ID) ||
    LIBRECHAT_ECHO_AGENT_ID;
  /** 主办方改过配置的助手用它自己的 Agent，其余用部署时建好的 */
  return async function agentOf(module, eventQuestion, assistant) {
    if (assistant?.customized) {
      if (!ownAgents) throw new Error("暂时无法同步本场助手，请稍后重试");
      return ownAgents.ensure(assistant);
    }
    return agentFor(module, eventQuestion);
  };
}

function withUiTools(redis: TurnRuntime["redis"], tools: ToolSource) {
  // ui.* 只发前端指令，需要写事件流，所以在这里和 Redis 一起创建
  // 内容要读数据、由服务端生成的 ui 工具（ui.show_people 等）由各模块自己提供，这里只补通用的
  const uiTools = createUiTools(redis);
  return async () => {
    const own = typeof tools === "function" ? await tools() : tools;
    const provided = new Set(own.map((tool) => tool.definition.name));
    return [...own, ...uiTools.filter((tool) => !provided.has(tool.definition.name))];
  };
}

export async function createAgentRuntime(
  db: Db,
  authenticate: Authenticate | undefined,
  env = process.env,
  tools: ToolSource = [],
  /** 找人及本场问答都必须核对授权。无助手服务时仅开放其他模块。 */
  assistants?: AssistantApi,
  matches?: MatchReview,
  profiles?: ProfileSelection,
) {
  const config = runtimeConfig(env);
  if (!config) return undefined;
  const authenticateUser = authenticate ?? identifyDeveloper(env);
  const redis = await connectRedis(config.REDIS_URL);
  const store = createAgentStore(db, matches);
  const callAgent = createLibreChat(config.LIBRECHAT_URL, config.LIBRECHAT_API_KEY);
  const reviewer = createReviewer({ env });
  const ownAgents = assistantAgents(db, env, config.LIBRECHAT_URL);
  const agentOf = selectAgent(env, config.LIBRECHAT_ECHO_AGENT_ID, ownAgents);
  const gateway = createGateway(
    redis,
    store,
    config.MCP_SERVICE_KEY,
    withUiTools(redis, tools),
    assistants,
    matches,
    profiles,
  );
  const register = conversationRoutes(
    { redis, store, callAgent, agentOf, reviewer },
    authenticateUser,
    assistants,
    matches,
    profiles,
  );
  return { register, gateway, redis, close: () => redis.quit() };
}
