import { createDb } from "@jiaoji/db";
import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { createAgentRuntime } from "./agent";
import { createIdentityModuleFromEnv } from "./auth";

const port = Number(process.env.API_PORT ?? 4000);
const db = process.env.DATABASE_URL ? createDb().db : undefined;
const identity = createIdentityModuleFromEnv();
const agent = db ? await createAgentRuntime(db, identity?.authenticate) : undefined;
const { app } = createApp([
  ...(identity ? [identity.register] : []),
  ...(agent ? [agent.register] : []),
]);
if (agent) app.route("/mcp", agent.gateway);
serve({ fetch: app.fetch, port, hostname: process.env.API_HOST ?? "127.0.0.1" }, (info) => {
  console.info(`api 已启动：http://localhost:${info.port}`);
});
