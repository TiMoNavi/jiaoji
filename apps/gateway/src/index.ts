import { serve } from "@hono/node-server";
import { log, onShutdown } from "@jiaoji/service-kit";
import type { IncomingMessage } from "node:http";
import { createGateway } from "./app";
import { limitsFromEnv } from "./limit";
import { upstreamsFromEnv } from "./routes";

// 前面还有反向代理时设 1，按它写进 X-Forwarded-For 的最后一个地址限流
const behindProxy = process.env.GATEWAY_TRUST_PROXY === "1";

const app = createGateway({
  upstreams: upstreamsFromEnv(process.env),
  limits: limitsFromEnv(process.env),
  addressOf: (request, env) =>
    (behindProxy && request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim()) ||
    (env as { incoming?: IncomingMessage }).incoming?.socket.remoteAddress,
});
const port = Number(process.env.GATEWAY_PORT ?? 4200);
const server = serve(
  { fetch: app.fetch, port, hostname: process.env.GATEWAY_HOST ?? "127.0.0.1" },
  (info) => log("info", "gateway 已启动", { port: info.port }),
);
onShutdown(
  () =>
    new Promise<void>((resolve) => {
      const force = setTimeout(() => {
        if ("closeAllConnections" in server) server.closeAllConnections();
      }, 6_000);
      server.close(() => {
        clearTimeout(force);
        resolve();
      });
      if ("closeIdleConnections" in server) server.closeIdleConnections();
    }),
);
