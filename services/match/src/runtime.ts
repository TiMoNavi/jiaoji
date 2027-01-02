/**
 * 推荐模块的装配：从环境变量创建模型客户端、成员数据、会话存储，返回要挂到 API 和 MCP 网关的东西。
 *
 * 需要：DEEPSEEK_API_KEY。成员数据来源：
 * - 传入 `overrides.data`：线上是 `createDbMatchData(db)`（db-data.ts，读已发布的画像并经 policy 裁剪）；
 * - MATCH_SEED_FILE：本地联调的 JSON（见 data.ts），只能在非生产环境使用。
 * 对话所在的活动：MATCH_EVENT_ID（本地联调）；线上由对话和活动的关联给出（14、30）。
 */
import { Uuid } from "@jiaoji/schema";
import type { EventContext } from "@jiaoji/schema";
import { createClient } from "redis";
import type { ApiModule } from "@jiaoji/server";
import { sameSecret } from "@jiaoji/server";
import { type AgentTool } from "@jiaoji/server";
import { loadSeedMatchData } from "./data";
import { redisExposure } from "./exposure-redis";
import { createDeepseekClient } from "./llm";
import { createMatchModule } from "./routes";
import { MemorySessions, createMatchService } from "./service";
import type { MatchData, MatchService, MatchSessions } from "./service";
import { RedisSessions } from "./sessions";
import { createMatchTools } from "./tools";

export interface MatchRuntime {
  service: MatchService;
  tools: AgentTool[];
  register: ApiModule;
}

async function sessionStorage(env: NodeJS.ProcessEnv, provided: MatchSessions | undefined) {
  // 会话和曝光计数都放 Redis，推荐才能多开几个实例；没配 Redis 时两者都在进程内
  let sessions = provided;
  let exposure: ReturnType<typeof redisExposure> | undefined;
  if (env.REDIS_URL) {
    const redis = createClient({ url: env.REDIS_URL });
    redis.on("error", () => console.warn("推荐会话 Redis 暂不可用"));
    await redis.connect();
    sessions ??= new RedisSessions(redis);
    exposure = redisExposure(redis);
  }
  sessions ??= new MemorySessions();
  return { sessions, exposure };
}
function developmentAuth(
  env: NodeJS.ProcessEnv,
  authenticate?: (request: Request) => Promise<string | null>,
) {
  const devUser = Uuid.safeParse(env.JIAOJI_AGENT_DEV_USER_ID);
  return (
    authenticate ??
    (async (request: Request) =>
      env.NODE_ENV !== "production" &&
      devUser.success &&
      env.JIAOJI_AGENT_DEV_TOKEN &&
      sameSecret(
        request.headers.get("authorization") ?? undefined,
        `Bearer ${env.JIAOJI_AGENT_DEV_TOKEN}`,
      )
        ? devUser.data
        : null)
  );
}
function modelClient(env: NodeJS.ProcessEnv, apiKey: string) {
  return createDeepseekClient({
    apiKey,
    ...(env.DEEPSEEK_BASE_URL ? { baseUrl: env.DEEPSEEK_BASE_URL } : {}),
    // 用量打到日志里，多个实例的合计交给日志系统
    onUsage: ({ label, prompt, completion }) =>
      console.info("match.usage", { label, prompt, completion }),
  });
}
export async function createMatchRuntime(
  env: NodeJS.ProcessEnv,
  authenticate?: (request: Request) => Promise<string | null>,
  overrides: {
    data?: MatchData;
    sessions?: MatchSessions;
    /** 对话所在的活动；缺省用 MATCH_EVENT_ID（本地联调） */
    resolveEvent?: (owner: {
      userId: string;
      conversationId?: string;
    }) => Promise<string | undefined>;
    eventContext?: (eventId: string) => Promise<EventContext | null>;
  } = {},
): Promise<MatchRuntime | undefined> {
  if (!env.DEEPSEEK_API_KEY) return undefined;
  const eventId = env.MATCH_EVENT_ID;
  let data = overrides.data;
  if (!data && env.MATCH_SEED_FILE) {
    if (env.NODE_ENV === "production") throw new Error("生产环境不能使用 MATCH_SEED_FILE");
    data = await loadSeedMatchData(env.MATCH_SEED_FILE, eventId);
  }
  if (!data) return undefined;
  const { sessions, exposure } = await sessionStorage(env, overrides.sessions);
  const service = createMatchService({
    data,
    sessions,
    ...(exposure ? { exposure } : {}),
    chat: modelClient(env, env.DEEPSEEK_API_KEY),
    resolveEvent: overrides.resolveEvent ?? (async () => eventId),
    ...(overrides.eventContext ? { eventContext: overrides.eventContext } : {}),
  });
  const auth = developmentAuth(env, authenticate);
  return {
    service,
    tools: createMatchTools(service),
    register: createMatchModule(service, auth),
  };
}
