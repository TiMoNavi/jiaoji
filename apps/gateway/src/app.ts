/**
 * 反向代理。只转 /api/*：服务间接口和 /mcp 不对外。
 * Cookie、Origin、重定向和流式响应原样透传。
 */
import { apiError } from "@jiaoji/schema";
import { log } from "@jiaoji/service-kit";
import { Hono } from "hono";
import type { GatewayLimits } from "./limit";
import { upstreamFor, type Upstreams } from "./routes";

/** 只对单跳有效的头，不转发 */
const HOP_BY_HOP = [
  "connection",
  "keep-alive",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-length",
];

export interface GatewayOptions {
  upstreams: Upstreams;
  fetch?: typeof fetch;
  limits?: GatewayLimits;
  /** 请求从哪个地址来；不给就不按地址限 */
  addressOf?: (request: Request, env: unknown) => string | undefined;
}

export function createGateway(options: GatewayOptions) {
  const { upstreams, fetch: send = fetch, limits = {}, addressOf } = options;
  const app = new Hono();

  app.get("/healthz", (c) => c.json({ ok: true, service: "gateway" }));

  app.all("/api/*", async (c) => {
    const incoming = new URL(c.req.url);
    const target = upstreamFor(incoming.pathname, upstreams) + incoming.pathname + incoming.search;

    const headers = new Headers(c.req.raw.headers);
    for (const name of HOP_BY_HOP) headers.delete(name);
    headers.delete("host");
    // 服务间用的头只能由我们自己的服务填，客户端带来的一律去掉
    for (const name of [...headers.keys()]) {
      if (name.startsWith("x-internal-")) headers.delete(name);
    }
    headers.set("accept-encoding", "identity");

    // 请求号由网关给，下游服务的日志和内部调用沿用它
    const requestId = crypto.randomUUID();
    headers.set("x-request-id", requestId);

    const method = c.req.method;
    const started = Date.now();
    const address = addressOf?.(c.req.raw, c.env);
    const session = headers.get("cookie");
    const allowed =
      (!address || !limits.address || (await limits.address.take(address))) &&
      (!session || !limits.session || (await limits.session.take(session)));
    if (!allowed) {
      log("warn", "限流", { request_id: requestId, path: incoming.pathname, address });
      const failure = apiError("rate_limited", "请求太频繁，请稍后再试");
      failure.body.error.request_id = requestId;
      return c.json(failure.body, 429, { "retry-after": "60" });
    }

    let response: Response;
    try {
      response = await send(target, {
        method,
        headers,
        body: method === "GET" || method === "HEAD" ? undefined : c.req.raw.body,
        redirect: "manual",
        signal: c.req.raw.signal,
        // 请求体是流时 Node 要求声明
        duplex: "half",
      } as RequestInit);
    } catch (error) {
      log("error", "上游不可用", { request_id: requestId, path: incoming.pathname, error });
      const failure = apiError("internal", "服务暂时不可用，请稍后再试");
      return c.json(failure.body, 502);
    }

    log("info", "请求", {
      request_id: requestId,
      method,
      path: incoming.pathname,
      status: response.status,
      ms: Date.now() - started,
    });

    const forwarded = new Headers(response.headers);
    for (const name of HOP_BY_HOP) forwarded.delete(name);
    forwarded.delete("content-encoding");
    return new Response(response.body, { status: response.status, headers: forwarded });
  });

  app.notFound((c) => c.json(apiError("not_found", "接口不存在").body, 404));
  return app;
}
