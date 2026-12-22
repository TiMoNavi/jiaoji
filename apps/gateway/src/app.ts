/**
 * 反向代理。只转 /api/*：服务间接口和 /mcp 不对外。
 * Cookie、Origin、重定向和流式响应原样透传。
 */
import { apiError } from "@jiaoji/schema";
import { Hono } from "hono";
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
}

export function createGateway({ upstreams, fetch: send = fetch }: GatewayOptions) {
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

    const method = c.req.method;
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
      console.error("上游不可用", { path: incoming.pathname, error });
      const failure = apiError("internal", "服务暂时不可用，请稍后再试");
      return c.json(failure.body, 502);
    }

    const forwarded = new Headers(response.headers);
    for (const name of HOP_BY_HOP) forwarded.delete(name);
    forwarded.delete("content-encoding");
    return new Response(response.body, { status: response.status, headers: forwarded });
  });

  app.notFound((c) => c.json(apiError("not_found", "接口不存在").body, 404));
  return app;
}
