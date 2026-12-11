/**
 * 办活动实验台的 API：真实的 Postgres、Redis、对话运行时和 MCP 网关，
 * 工具是真实的 event.* 加一个实验用的选项卡工具。没有登录模块，用本地联调令牌。
 * 由 tools/eval-event/lab/compose.yaml 里的 evlab-api 容器运行，说明见 tools/eval-event/lab/README.md。
 */
import { randomUUID } from "node:crypto";
import { serve } from "@hono/node-server";
import { createDb, users } from "@jiaoji/db";
import { createClient } from "redis";
import { createAgentRuntime } from "../src/agent";
import { appendEvent } from "../src/agent/replay";
import { createApp } from "../src/app";
import { createEventService, createEventTools } from "../src/events";
import type { AgentTool } from "../src/mcp/gateway";
import { askTool } from "../../../tools/eval-event/ask-tool";

if (process.env.NODE_ENV === "production") throw new Error("实验台不能用于生产环境");
const userId = process.env.JIAOJI_AGENT_DEV_USER_ID;
if (!userId || !process.env.REDIS_URL) throw new Error("缺少实验台环境变量");

const { db } = createDb();
await db
  .insert(users)
  .values({ id: userId, displayName: "实验主办方", ageBand: "adult" })
  .onConflictDoNothing();

const redis = createClient({ url: process.env.REDIS_URL });
await redis.connect();

const card: AgentTool = {
  namespace: "event",
  auditName: "ui.ask_choice",
  definition: {
    name: askTool.name,
    description: askTool.description,
    inputSchema: askTool.inputSchema as AgentTool["definition"]["inputSchema"],
  },
  async run(owner, input) {
    // 现有的 ui.ask_choice 指令一次只带一个问题，多个问题就发多条
    const { questions = [] } = input as {
      questions?: { question: string; options: { label: string; description?: string }[] }[];
    };
    for (const item of questions.filter((q) => q.options?.length >= 2).slice(0, 3)) {
      await appendEvent(redis, owner.conversationId, {
        type: "ui.directive",
        data: {
          directive_id: randomUUID(),
          tool: "ui.ask_choice",
          args: {
            question: item.question.slice(0, 200),
            options: item.options.slice(0, 8).map((option) => ({
              label: option.label.slice(0, 40),
              ...(option.description ? { description: option.description.slice(0, 120) } : {}),
            })),
            multi: false,
            allow_other: true,
          },
        },
      });
    }
    return { delivered: true };
  },
};

const tools = [...createEventTools(db, createEventService(db)), card];
const agent = await createAgentRuntime(db, undefined, process.env, tools);
if (!agent) throw new Error("对话运行时没有启动，检查 LIBRECHAT_* 和 MCP_SERVICE_KEY");
const { app } = createApp([agent.register]);
app.route("/mcp", agent.gateway);
serve({ fetch: app.fetch, port: 4100, hostname: "0.0.0.0" }, (info) => {
  console.info(`办活动实验台 API：端口 ${info.port}`);
});
