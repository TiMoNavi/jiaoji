/**
 * 各服务页面接口共用的检查：谁在请求、是不是本站页面发来的、参数和请求体合不合法。
 * 只此一份，新服务直接用，不要再各自抄一遍。
 */
import { Uuid } from "@jiaoji/schema";
import { AppError } from "@jiaoji/service-kit";
import type { Context } from "hono";
import type { z } from "zod";

export type Authenticate = (request: Request) => Promise<string | null>;

/** 经反向代理后，请求实际访问的来源（协议和主机） */
function requestOrigin(c: Context) {
  const url = new URL(c.req.url);
  const first = (name: string) => c.req.header(name)?.split(",")[0]?.trim();
  const proto = first("X-Forwarded-Proto");
  const protocol = proto === "https" || proto === "http" ? proto : url.protocol.slice(0, -1);
  return `${protocol}://${first("X-Forwarded-Host") || url.host}`;
}

/** 只接受本站页面发来的请求。sameHost 见 httpGuards */
export function requireOrigin(c: Context, origin: string, { sameHost = false } = {}) {
  const sent = c.req.header("Origin");
  if (sent !== origin && !(sameHost && sent === requestOrigin(c))) {
    throw new AppError("forbidden", "请从本站页面提交");
  }
}

export function httpGuards(
  authenticate: Authenticate,
  origin: string,
  /** sameHost：除了配置的来源，也接受请求实际访问的那个地址（局域网、备用域名打开的页面） */
  { sameHost = false }: { sameHost?: boolean } = {},
) {
  async function signedIn(c: Context) {
    const userId = await authenticate(c.req.raw);
    if (!userId) throw new AppError("unauthorized", "请先登录");
    return userId;
  }
  /** 写接口：先查来源，再认人 */
  async function writer(c: Context) {
    requireOrigin(c, origin, { sameHost });
    return signedIn(c);
  }
  return { signedIn, writer };
}

/** 读 JSON 请求体并按 schema 校验 */
export async function jsonBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  const value: unknown = await c.req.json().catch(() => {
    throw new AppError("bad_request", "请求体必须是 JSON");
  });
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AppError("validation_failed", "请检查填写的内容", result.error.issues);
  }
  return result.data;
}

/** 路径里的编号。格式不对按“没有这个东西”回答 */
export function uuidParam(c: Context, name: string, missing = "内容不存在") {
  const result = Uuid.safeParse(c.req.param(name));
  if (!result.success) throw new AppError("not_found", missing);
  return result.data;
}
