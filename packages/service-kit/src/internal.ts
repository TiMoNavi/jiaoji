/**
 * 内部接口的传输（13 第 5.2 节）：POST /internal/<服务>/<方法>，JSON 进出，
 * 服务间用同一个密钥。两端都按契约校验，不合约定就报错，不放行半截数据。
 */
import { timingSafeEqual } from "node:crypto";
import type { ApiErrorCode, InternalApi, InternalContract } from "@jiaoji/schema";
import { AppError } from "./errors";
import { currentRequestId } from "./runtime";

const TIMEOUT_MS = 5_000;
const RETRY_DELAY_MS = 200;
/** 这些状态说明对方暂时不在，不是请求本身有问题 */
const TRANSIENT = [502, 503, 504];

export function requireInternalToken(value: string | undefined): string {
  if (!value || value.length < 32) throw new Error("INTERNAL_SERVICE_TOKEN 至少 32 个字符");
  return value;
}

function authorized(header: string | null, token: string): boolean {
  const given = Buffer.from(header ?? "");
  const wanted = Buffer.from(`Bearer ${token}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/** 提供方：返回处理函数，挂到 POST /internal/<服务>/:method 上 */
export function internalHandler<C extends InternalContract>(
  contract: C,
  implementation: InternalApi<C>,
  token: string,
) {
  return async (name: string, request: Request): Promise<Response> => {
    if (!authorized(request.headers.get("authorization"), token)) {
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
        // 422 是对方给出的业务结论（找不到、不允许等），照原样抛给调用方
        if (response.status === 422) {
          const { error } = (await response.json()) as {
            error: { code: ApiErrorCode; message: string; details?: unknown };
          };
          throw new AppError(error.code, error.message, error.details);
        }
        if (!response.ok) throw new InternalCallError(`${call} 返回 ${response.status}`);
        return output.parse(await response.json());
      },
    ]),
  ) as InternalApi<C>;
}
