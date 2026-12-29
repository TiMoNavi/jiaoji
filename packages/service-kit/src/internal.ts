/**
 * 内部接口的传输（13 第 5.2 节）：POST /internal/<服务>/<方法>，JSON 进出。
 * 每个服务有自己的密钥，被调用方只拿到各家密钥的哈希：能认出是谁，但冒充不了别人。
 * 两端都按契约校验，不合约定就报错，不放行半截数据。
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { ApiErrorCode, InternalApi, InternalContract } from "@jiaoji/schema";
import { allowedCallers, type ServiceName } from "./callers";
import { AppError } from "./errors";
import { currentRequestId } from "./runtime";

const TIMEOUT_MS = 5_000;
const RETRY_DELAY_MS = 200;
/** 这些状态说明对方暂时不在，不是请求本身有问题 */
const TRANSIENT = [502, 503, 504];

/** 调用方的名字 → 它密钥的 SHA-256（十六进制） */
export type CallerHashes = Record<string, string>;

export interface ServiceAuth {
  /** 调别人时带的凭据："服务名.密钥" */
  token: string;
  /** 不填时（测试里几个模块装在一个进程）改为比对同一个 token */
  callers?: CallerHashes;
}

/** 生产进程的凭据：自己的密钥在 SERVICE_TOKEN，各家的哈希在 INTERNAL_CALLER_HASHES */
export function serviceAuth(
  env: Record<string, string | undefined>,
  self: ServiceName,
): Required<ServiceAuth> {
  const secret = env.SERVICE_TOKEN;
  if (!secret || secret.length < 32) throw new Error("SERVICE_TOKEN 至少 32 个字符");
  const callers = Object.fromEntries(
    (env.INTERNAL_CALLER_HASHES ?? "")
      .split(",")
      .map((entry) => entry.trim().split(":"))
      .filter(([name, hash]) => name && /^[0-9a-f]{64}$/.test(hash ?? "")),
  ) as CallerHashes;
  if (Object.keys(callers).length === 0) {
    throw new Error("INTERNAL_CALLER_HASHES 没有配置（运行 sh infra/gen-env.sh）");
  }
  return { token: `${self}.${secret}`, callers };
}

export type Verify = (authorization: string, method?: string) => boolean;

function equal(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

// 服务登记只授权双方通信，具体方法按数据用途收窄。未列出的旧调用沿用原服务规则。
type MethodRights = Partial<Record<ServiceName, Partial<Record<ServiceName, readonly string[]>>>>;
const methodRights: MethodRights = {
  notify: {
    identity: ["authenticate", "cards", "isDeleting"],
    signup: ["activeMembers", "membership", "managers"],
    event: ["gates", "context", "notificationTarget"],
    activity: ["notificationTarget"],
    contact: ["notificationTarget", "availableIntroductions"],
  },
  api: {
    event: ["memberHome"],
    profile: ["publishedAt", "publishedSummary", "publishedUserIds", "home", "unpublish"],
    roster: ["reconciliation", "summary"],
    match: ["feedbackSummary"],
    assistant: ["matchEnabled"],
  },
  activity: { profile: ["publishedUserIds"] },
  assistant: { profile: ["publishedUserIds"], activity: ["enabledKinds"] },
  agent: {
    match: ["sessionVisible", "applicationFacts", "skillChart"],
    event: ["retentionDue", "gates"],
    profile: ["interviewSelection", "storySources"],
  },
  contact: { event: ["gates"], match: ["recommendationSource"] },
  match: {
    event: ["gates", "context", "retentionDue"],
    profile: ["matchEvidence", "matchPage", "publishedAt", "publishedUserIds"],
    roster: ["cleanup"],
  },
  profile: { file: ["savePhoto", "checkPhotos", "readPhoto"] },
  signup: { profile: ["publishedUserIds"] },
};

type Allowed = ServiceName | readonly ServiceName[];
const restrictedCallers: Partial<Record<ServiceName, Record<string, Allowed>>> = {
  agent: { unbindEvent: "event" },
  event: {
    memberHome: "api",
    readPoster: "share",
    retentionDue: ["match", "agent"],
    setPoster: "share",
  },
  signup: { managers: "notify", join: "api" },
  contact: { availableIntroductions: "notify", incomingSource: "match" },
  roster: { cleanup: "match", reconciliation: "api" },
  profile: {
    storySources: "agent",
    interviewSelection: "agent",
    matchEvidence: "match",
    matchPage: "match",
    unpublish: "api",
    home: "api",
    publishedSummary: "api",
  },
  match: { applicationFacts: "agent", skillChart: "agent" },
  assistant: { matchEnabled: "api" },
};

function permitted(self: ServiceName, name: ServiceName, method?: string) {
  const selected = methodRights[name]?.[self];
  if (selected && (!method || !selected.includes(method))) return false;
  const required = method && restrictedCallers[self]?.[method];
  if (!required) return true;
  return typeof required === "string" ? required === name : required.includes(name);
}

const requiresNamedCaller: Partial<Record<ServiceName, readonly string[]>> = {
  roster: ["cleanup"],
  profile: ["publishedSummary", "interviewSelection", "storySources"],
  match: ["applicationFacts", "skillChart"],
  agent: ["unbindEvent"],
  event: ["retentionDue"],
};

/** 这个服务的业务接口或工具接口接受谁 */
export function internalGuard(
  self: ServiceName,
  kind: "api" | "tools",
  { token, callers }: ServiceAuth,
): string | Verify {
  if (!callers) {
    if (kind !== "api") return token;
    const restricted = requiresNamedCaller[self];
    if (!restricted) return token;
    return (header, method) =>
      (!method || !restricted.includes(method)) && equal(header, "Bearer " + token);
  }
  const allowed: string[] = allowedCallers(self, kind);
  return (authorization, method) => {
    const [, name, secret] = /^Bearer ([a-z]+)\.(.+)$/.exec(authorization) ?? [];
    if (!name || !secret || !allowed.includes(name) || !callers[name]) return false;
    if (kind === "api" && !permitted(self, name as ServiceName, method)) return false;
    return equal(createHash("sha256").update(secret).digest("hex"), callers[name]);
  };
}

/** 提供方：返回处理函数，挂到 POST /internal/<服务>/:method 上 */
export function internalHandler<C extends InternalContract>(
  contract: C,
  implementation: InternalApi<C>,
  auth: string | Verify,
) {
  const authorized: Verify =
    typeof auth === "string" ? (header) => equal(header, `Bearer ${auth}`) : auth;
  return async (name: string, request: Request): Promise<Response> => {
    if (!authorized(request.headers.get("authorization") ?? "", name)) {
      return Response.json({ error: "未授权" }, { status: 401 });
    }
    if (!Object.hasOwn(contract, name)) {
      return Response.json({ error: "没有这个方法" }, { status: 404 });
    }
    const input = contract[name]!.input.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return Response.json({ error: "参数不符合约定" }, { status: 400 });
    try {
      const output = await implementation[name]!(input.data as never);
      return Response.json(contract[name]!.output.parse(output));
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      const { code, message, details } = error;
      return Response.json({ error: { code, message, details } }, { status: 422 });
    }
  };
}

/** 对方连不上、超时或没有正常回应。API 层据此回 503，而不是当成自己的故障 */
export class InternalCallError extends Error {
  override name = "InternalCallError";
}

type AttemptResult =
  { response: Response; cause: undefined } | { response: undefined; cause: unknown };

async function requestWithRetry(
  call: string,
  attempt: () => Promise<AttemptResult>,
  retry?: boolean,
) {
  // 只重试只读方法，且只在连不上或对方暂时不在时；超时不重试，免得把等待翻倍
  let result = await attempt();
  const transient = result.response
    ? TRANSIENT.includes(result.response.status)
    : (result.cause as Error | undefined)?.name !== "TimeoutError";
  if (retry && transient) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    result = await attempt();
  }
  const { response } = result;
  if (!response) throw new InternalCallError(`${call} 连不上`, { cause: result.cause });
  return response;
}

async function parseResponse(
  call: string,
  response: Response,
  output: InternalContract[string]["output"],
) {
  // 422 是对方给出的业务结论（找不到、不允许等），照原样抛给调用方
  if (response.status === 422) {
    const { error } = (await response.json()) as {
      error: { code: ApiErrorCode; message: string; details?: unknown };
    };
    throw new AppError(error.code, error.message, error.details);
  }
  if (!response.ok) throw new InternalCallError(`${call} 返回 ${response.status}`);
  return output.parse(await response.json());
}

/** 调用方：和本地实现同一个类型。出错和超时都抛异常，由调用处决定怎么降级 */
export function internalClient<C extends InternalContract>(
  service: string,
  contract: C,
  options: { url: string; token: string; fetch?: typeof fetch },
): InternalApi<C> {
  const send = options.fetch ?? fetch;
  const base = new URL(options.url).origin;
  return Object.fromEntries(
    Object.entries(contract).map(([name, { output, timeoutMs, retry }]) => [
      name,
      async (input: unknown) => {
        const call = `内部接口 ${service}.${name}`;
        const requestId = currentRequestId();
        // 不用 instanceof 区分成败：@hono/node-server 会替换全局的 Response，fetch 返回的不是它
        const attempt = () =>
          send(`${base}/internal/${service}/${name}`, {
            method: "POST",
            headers: {
              authorization: `Bearer ${options.token}`,
              "content-type": "application/json",
              ...(requestId ? { "x-request-id": requestId } : {}),
            },
            body: JSON.stringify(input),
            signal: AbortSignal.timeout(timeoutMs ?? TIMEOUT_MS),
          }).then(
            (response) => ({ response, cause: undefined }),
            (cause: unknown) => ({ response: undefined, cause }),
          );
        const response = await requestWithRetry(call, attempt, retry);
        return parseResponse(call, response, output);
      },
    ]),
  ) as InternalApi<C>;
}
