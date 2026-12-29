/**
 * 只开放 /api/*。页面拼装在本进程，业务请求转到所属进程。
 * Cookie、Origin、重定向和流式响应原样透传。
 */
import { apiError, moduleHost, type ServiceHost } from "@jiaoji/schema";
import { finishRegistration, registrationInviteHeader } from "@jiaoji/server";
import { log, withRequestId } from "@jiaoji/service-kit";
import { Hono, type Context } from "hono";
import type { GatewayLimits } from "./limit";
import { routeFor } from "./routes";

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
  urls: Record<ServiceHost, string>;
  local: (request: Request) => Response | Promise<Response>;
  join: Parameters<typeof finishRegistration>[1];
  fetch?: typeof fetch;
  limits?: GatewayLimits;
  /** 请求从哪个地址来；不给就不按地址限 */
  addressOf?: (request: Request, env: unknown) => string | undefined;
}

function forwardingHeaders(request: Request) {
  const headers = new Headers(request.headers);
  for (const name of HOP_BY_HOP) headers.delete(name);
  headers.delete("host");
  headers.delete(registrationInviteHeader);
  // 服务间用的头只能由我们自己的服务填，客户端带来的一律去掉
  for (const name of [...headers.keys()]) {
    if (name.startsWith("x-internal-")) headers.delete(name);
  }
  headers.set("accept-encoding", "identity");
  return headers;
}

function requestOptions(request: Request, method: string, headers: Headers) {
  return {
    method,
    headers,
    body: method === "GET" || method === "HEAD" ? undefined : request.body,
    redirect: "manual",
    signal: request.signal,
    // 请求体是流时 Node 要求声明
    duplex: "half",
  } as RequestInit;
}

function proxyResponse(response: Response) {
  const forwarded = new Headers(response.headers);
  for (const name of HOP_BY_HOP) forwarded.delete(name);
  forwarded.delete("content-encoding");
  forwarded.delete(registrationInviteHeader);
  return new Response(response.body, { status: response.status, headers: forwarded });
}

async function dispatch(options: GatewayOptions, request: Request, url: URL, headers: Headers) {
  const service = routeFor(url.pathname, request.method);
  const init = requestOptions(request, request.method, headers);
  if (!service) return options.local(new Request(request.url, init));

  const target = options.urls[moduleHost(service)] + url.pathname + url.search;
  const send = options.fetch ?? fetch;
  // 只限制等上游开始响应的时间，不能给已经建立的对话流设总时长。
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 300_000);
  try {
    const signal = AbortSignal.any([request.signal, timeout.signal]);
    const response = await send(target, { ...init, signal });
    if (
      service === "identity" &&
      request.method === "POST" &&
      url.pathname === "/api/auth/register"
    )
      return await finishRegistration(response, options.join);
    return response;
  } finally {
    clearTimeout(timer);
  }
}

function rateLimited(c: Context, requestId: string, path: string, address?: string) {
  log("warn", "限流", { request_id: requestId, path, address });
  const failure = apiError("rate_limited", "请求太频繁，请稍后再试");
  failure.body.error.request_id = requestId;
  return c.json(failure.body, 429, { "retry-after": "60" });
}

function proxyHandler(options: GatewayOptions) {
  const { limits = {}, addressOf } = options;
  return async (c: Context) => {
    const incoming = new URL(c.req.url);
    const path = incoming.pathname.replace(/^\/api\/invites\/[^/]+/, "/api/invites/:code");
    const headers = forwardingHeaders(c.req.raw);
    // 请求号由网关给，下游服务的日志和内部调用沿用它
    const requestId = crypto.randomUUID();
    headers.set("x-request-id", requestId);

    const started = Date.now();
    const address = addressOf?.(c.req.raw, c.env);
    const session = headers.get("cookie");
    const allowed =
      (!address || !limits.address || (await limits.address.take(address))) &&
      (!session || !limits.session || (await limits.session.take(session)));
    if (!allowed) return rateLimited(c, requestId, path, address);

    let response: Response;
    try {
      response = await withRequestId(requestId, () =>
        dispatch(options, c.req.raw, incoming, headers),
      );
    } catch (error) {
      const reason = error instanceof Error ? error.name : "unknown";
      log("error", "上游不可用", { request_id: requestId, path, reason });
      const failure = apiError("internal", "服务暂时不可用，请稍后再试");
      return c.json(failure.body, 502);
    }

    log("info", "请求", {
      request_id: requestId,
      method: c.req.method,
      path,
      status: response.status,
      ms: Date.now() - started,
    });
    return proxyResponse(response);
  };
}

export function createGateway(options: GatewayOptions) {
  const forward = proxyHandler(options);
  const app = new Hono();

  app.get("/healthz", (c) => c.json({ ok: true, service: "gateway" }));

  app.all("/api/*", forward);
  app.notFound((c) => c.json(apiError("not_found", "接口不存在").body, 404));
  return app;
}
