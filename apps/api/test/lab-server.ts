/**
 * 办活动实验台的 API：真实的 Postgres、Redis、对话运行时和 MCP 网关，
 * 工具是真实的 event.* 和 ui.*（ui.* 由对话运行时自己带上）。没有登录模块，用本地联调令牌。
 * 由 infra/compose.yaml 里的 evlab-api 容器（profile event-lab）运行，说明见 tools/eval-event/lab/README.md。
 */
import { serve } from "@hono/node-server";
import { createDb } from "@jiaoji/db";
import { users } from "@jiaoji/identity/db";
import { createAgentRuntime } from "@jiaoji/agent";
import { createApp } from "@jiaoji/server";
import { createEventService, createEventTools } from "./support/local/events";

if (process.env.NODE_ENV === "production") throw new Error("实验台不能用于生产环境");
const userId = process.env.JIAOJI_AGENT_DEV_USER_ID;
if (!userId || !process.env.REDIS_URL) throw new Error("缺少实验台环境变量");

const { db } = createDb();
await db
  .insert(users)
  .values({ id: userId, displayName: "实验主办方", ageBand: "adult" })
  .onConflictDoNothing();

const tools = createEventTools(db, createEventService(db));
const agent = await createAgentRuntime(db, undefined, process.env, tools);
if (!agent) throw new Error("对话运行时没有启动，检查 LIBRECHAT_* 和 MCP_SERVICE_KEY");
const { app } = createApp([agent.register]);
app.route("/mcp", agent.gateway);
serve({ fetch: app.fetch, port: 4100, hostname: "0.0.0.0" }, (info) => {
  console.info(`办活动实验台 API：端口 ${info.port}`);
});
