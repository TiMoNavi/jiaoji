/**
 * 给主办方改过配置的助手各建一个 LibreChat Agent，只挂它获准的工具（17 第 8 节）。
 * 用到时才建，配置变了就更新。没改过配置的助手共用初始化脚本建好的那一个。
 *
 * LibreChat 的管理接口不收 API key，要用服务账号登录。
 */
import { createHash } from "node:crypto";
import { getTool, toMcpToolName, type ResolvedAssistant } from "@jiaoji/schema";
import { failedResponse, LibreChatFailure } from "./librechat-failure";

/** LibreChat 会拒绝不像浏览器的请求 */
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const SKILL_TTL_MS = 60_000;

export interface RuntimeAgents {
  get(ref: string): Promise<{ agentId: string; fingerprint: string } | undefined>;
  /** 已经有别的进程登记了就不写，返回登记在案的那个 */
  claim(ref: string, agentId: string, fingerprint: string): Promise<string>;
  update(ref: string, agentId: string, fingerprint: string): Promise<void>;
}

/** 契约名 match.find → LibreChat 里的 match_find_mcp_jiaoji-match */
export function libreChatTool(name: string) {
  const tool = getTool(name);
  if (!tool) throw new Error(`契约里没有工具 ${name}`);
  return `${toMcpToolName(name)}_mcp_jiaoji-${tool.namespace}`;
}

async function requestLibreChat(
  baseUrl: string,
  send: typeof fetch,
  token: string | undefined,
  method: string,
  path: string,
  body?: unknown,
) {
  const signal = AbortSignal.timeout(20_000);
  try {
    return await send(new URL(path, baseUrl), {
      method,
      redirect: "error",
      headers: {
        "User-Agent": USER_AGENT,
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    const operation = token ? "助手同步" : "服务账号登录";
    throw new LibreChatFailure(operation, signal.aborted ? signal.reason : error);
  }
}

async function readResult<T>(operation: "服务账号登录" | "助手同步", response: Response) {
  if (!response.ok) throw await failedResponse(operation, response);
  try {
    const data = (await response.json()) as T & { error?: unknown };
    if (data?.error) throw new LibreChatFailure(operation, data, response.status);
    return data;
  } catch (error) {
    if (error instanceof LibreChatFailure) throw error;
    throw new LibreChatFailure(operation, error, response.status);
  }
}

function agentApi(baseUrl: string, email: string, password: string, send: typeof fetch) {
  let token: string | undefined;
  const raw = (method: string, path: string, body?: unknown) =>
    requestLibreChat(baseUrl, send, token, method, path, body);
  async function login() {
    token = undefined;
    const response = await raw("POST", "/api/auth/login", { email, password });
    const value = await readResult<{ token?: string }>("服务账号登录", response);
    if (!value?.token || typeof value.token !== "string")
      throw new LibreChatFailure("服务账号登录", value, response.status);
    token = value.token;
  }

  /** 登录过期只重试一次。原助手已删除时允许重新建立。 */
  async function call<T>(method: string, path: string, body?: unknown): Promise<T | null> {
    if (!token) await login();
    let response = await raw(method, path, body);
    if (response.status === 401) {
      void response.body?.cancel().catch(() => undefined);
      await login();
      response = await raw(method, path, body);
    }
    if (response.status === 404 && (method === "PATCH" || method === "DELETE")) {
      void response.body?.cancel().catch(() => undefined);
      return null;
    }
    return readResult<T>("助手同步", response);
  }
  return call;
}

type AgentCall = ReturnType<typeof agentApi>;

function skillDirectory(call: AgentCall, now: () => number) {
  let skills: { at: number; ids: Map<string, string> } | undefined;
  return async function skillId(name: string) {
    // 初始化脚本重跑会换掉编号，所以只缓存一小会儿
    if (!skills || now() - skills.at > SKILL_TTL_MS) {
      const found = await call<{ skills?: { _id?: string; id?: string; name: string }[] }>(
        "GET",
        "/api/skills",
      );
      skills = {
        at: now(),
        ids: new Map((found?.skills ?? []).map((skill) => [skill.name, (skill._id ?? skill.id)!])),
      };
    }
    const id = skills.ids.get(name);
    if (!id) throw new Error(`LibreChat 里没有导入技能 ${name}`);
    return id;
  };
}

type Agent = { id?: string; tools?: string[] };
function checked(agent: Agent, tools: string[]) {
  // 响应里不能缺工具，也不能留着刚刚撤回的工具。
  if (
    !agent.id ||
    !Array.isArray(agent.tools) ||
    tools.length !== agent.tools.length ||
    tools.some((tool) => !agent.tools?.includes(tool)) ||
    new Set(tools).size !== tools.length
  )
    throw new Error("LibreChat 没有给助手配上全部工具");
  return agent.id;
}

interface AgentSync {
  provider: string;
  model: string;
  store: RuntimeAgents;
  call: AgentCall;
  skillId: ReturnType<typeof skillDirectory>;
}

async function agentSettings(
  { provider, model, skillId }: AgentSync,
  assistant: ResolvedAssistant,
) {
  return {
    name: `交集助手 ${assistant.ref}`,
    provider,
    model,
    model_parameters: {},
    tools: assistant.tools.map(libreChatTool),
    instructions: assistant.instructions,
    ...(assistant.skill ? { skills_enabled: true, skills: [await skillId(assistant.skill)] } : {}),
  };
}

async function syncAgent(runtime: AgentSync, assistant: ResolvedAssistant): Promise<string> {
  if (!assistant.enabled) throw new Error("这个助手已经关闭");
  const { store, call } = runtime;
  const settings = await agentSettings(runtime, assistant);
  const fingerprint = createHash("sha256").update(JSON.stringify(settings)).digest("hex");
  const known = await store.get(assistant.ref);
  if (known?.fingerprint === fingerprint) return known.agentId;
  if (known) {
    const updated = await call<Agent>("PATCH", `/api/agents/${known.agentId}`, settings);
    if (updated) {
      const id = checked(updated, settings.tools);
      await store.update(assistant.ref, id, fingerprint);
      return id;
    }
  }
  const created = await call<Agent>("POST", "/api/agents", settings);
  const id = checked(created ?? {}, settings.tools);
  if (known) {
    // 原来那个在 LibreChat 里已经被删掉了
    await store.update(assistant.ref, id, fingerprint);
    return id;
  }
  const winner = await store.claim(assistant.ref, id, fingerprint);
  if (winner !== id) await call("DELETE", `/api/agents/${id}`);
  return winner;
}

/** 默认模板也可能因为本场板块不全而定制，普通问答与找人不能共用同一个运行时。 */
function forRuntime(assistant: ResolvedAssistant) {
  if (assistant.event_id && assistant.ref.startsWith("preset:")) {
    return { ...assistant, ref: `${assistant.purpose ?? "people"}:preset:${assistant.event_id}` };
  }
  return assistant.purpose === "activity"
    ? { ...assistant, ref: `activity:${assistant.ref}` }
    : assistant;
}

export function createLibreChatAgents(options: {
  baseUrl: string;
  email: string;
  password: string;
  store: RuntimeAgents;
  provider?: string;
  model?: string;
  fetch?: typeof fetch;
  now?: () => number;
}) {
  const { baseUrl, email, password, store, now = Date.now } = options;
  const { provider = "DeepSeek 官方", model = "deepseek-flash", fetch: send = fetch } = options;
  const call = agentApi(baseUrl, email, password, send);
  const skillId = skillDirectory(call, now);
  const runtime = { provider, model, store, call, skillId };
  const running = new Map<string, Promise<string>>();
  return {
    /** 返回这份配置对应的 Agent 编号；没有就建，变了就更新 */
    ensure(config: ResolvedAssistant): Promise<string> {
      const assistant = forRuntime(config);
      const current = running.get(assistant.ref);
      const next = (current ?? Promise.resolve(""))
        .catch(() => "")
        .then(() => syncAgent(runtime, assistant))
        .finally(() => {
          if (running.get(assistant.ref) === next) running.delete(assistant.ref);
        });
      running.set(assistant.ref, next);
      return next;
    },
  };
}
