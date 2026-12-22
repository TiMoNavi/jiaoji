import { serve } from "@hono/node-server";
import { createGateway } from "./app";
import { upstreamsFromEnv } from "./routes";

const app = createGateway({ upstreams: upstreamsFromEnv(process.env) });
const port = Number(process.env.GATEWAY_PORT ?? 4200);
serve({ fetch: app.fetch, port, hostname: process.env.GATEWAY_HOST ?? "127.0.0.1" }, (info) => {
  console.info(`gateway 已启动：http://localhost:${info.port}`);
});
