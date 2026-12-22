/**
 * 内部接口的传输（13 第 5.2 节）：POST /internal/<服务>/<方法>，JSON 进出，
 * 服务间用同一个密钥。两端都按契约校验，不合约定就报错，不放行半截数据。
 */
import { timingSafeEqual } from "node:crypto";
import type { InternalApi, InternalContract } from "@jiaoji/schema";

const TIMEOUT_MS = 5_000;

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
    const output = await implementation[name]!(input.data as never);
    return Response.json(contract[name]!.output.parse(output));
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
    Object.entries(contract).map(([name, { output }]) => [
      name,
      async (input: unknown) => {
        const call = `内部接口 ${service}.${name}`;
        const response = await send(`${base}/internal/${service}/${name}`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${options.token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify(input),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        }).catch((cause: unknown) => {
          throw new InternalCallError(`${call} 连不上`, { cause });
        });
        if (!response.ok) throw new InternalCallError(`${call} 返回 ${response.status}`);
        return output.parse(await response.json());
      },
    ]),
  ) as InternalApi<C>;
}
