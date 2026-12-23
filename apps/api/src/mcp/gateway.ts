import { randomUUID, timingSafeEqual } from "node:crypto";
import { UiDirective, Uuid } from "@jiaoji/schema";
import { Hono } from "hono";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { appendEvent } from "../agent/replay";
import type { Redis } from "../agent/replay";
import type { createAgentStore } from "../agent/store";

export type Delegation = { userId: string; conversationId: string; turn: number };
/** 工具运行时可以用的服务端能力 */
export type ToolContext = {
  /** 向本轮对话的 SSE 流里推一个 ui.directive（生成式 UI）；内容按契约校验，返回 directive_id */
  emitUi: (directive: DirectiveBody) => Promise<string>;
};
type DirectiveBody = UiDirective extends infer D
  ? D extends UiDirective
    ? Omit<D, "directive_id">
    : never
  : never;
export type ToolSource = AgentTool[] | (() => Promise<AgentTool[]>);
export type AgentTool = {
  namespace: string;
  auditName?: string;
  definition: Tool;
  /** 网关调用时总会带上 ctx；直接调用（测试）可以不传 */
  run: (owner: Delegation, input: unknown, ctx?: ToolContext) => Promise<unknown>;
};

const delegationKey = (id: string) => `jiaoji:delegation:${id}`;
export const delegate = (redis: Redis, runId: string, value: Delegation) =>
  redis.set(delegationKey(runId), JSON.stringify(value), { EX: 120 });
export const revoke = (redis: Redis, runId: string) => redis.del(delegationKey(runId));

export function sameSecret(supplied: string | undefined, secret: string) {
  if (!supplied) return false;
  const value = Buffer.from(supplied);
  const expected = Buffer.from(secret);
  return value.length === expected.length && timingSafeEqual(value, expected);
}

const echo: AgentTool = {
  namespace: "test",
  definition: {
    name: "echo",
    description: "调用此工具确认本轮服务端委派有效。无需传入参数。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  async run(_owner, input) {
    if (input && (typeof input !== "object" || Array.isArray(input) || Object.keys(input).length)) {
      throw new Error("回声工具不接受参数");
    }
    return { ok: true, message: "本轮委派有效" };
  },
};

export function createGateway(
  redis: Redis,
  store: ReturnType<typeof createAgentStore>,
  secret: string,
  tools: ToolSource = [],
) {
  const gateway = new Hono();
  const load = typeof tools === "function" ? tools : async () => tools;
  gateway.post("/:namespace", async (c) => {
    if (!sameSecret(c.req.header("authorization"), `Bearer ${secret}`)) {
      return c.json({ error: "未授权的 MCP 服务" }, 401);
    }
    const namespace = c.req.param("namespace");
    const exposed = [echo, ...(await load())].filter((tool) => tool.namespace === namespace);
    if (exposed.length === 0) return c.notFound();
    const runId = c.req.header("x-run-id");
    const server = new Server(
      { name: `jiaoji-${namespace}`, version: "0.1.0" },
      { capabilities: { tools: {} } },
    );
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: exposed.map((tool) => tool.definition),
    }));
    server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
      const result = (text: string, isError = false) => ({
        content: [{ type: "text" as const, text }],
        isError,
      });
      const tool = exposed.find((entry) => entry.definition.name === params.name);
      if (!tool) return result("不存在此工具", true);
      const delegated =
        runId && Uuid.safeParse(runId).success ? await redis.get(delegationKey(runId)) : null;
      if (!delegated || !runId) return result("本轮委派无效或已过期", true);
      const owner = JSON.parse(delegated) as Delegation;
      const callId = randomUUID();
      const auditName = tool.auditName ?? `${namespace}.${tool.definition.name}`;
      const seq = await appendEvent(redis, owner.conversationId, {
        type: "tool.started",
        data: { call_id: callId, tool: auditName, summary: "正在调用工具" },
      });
      const ctx: ToolContext = {
        async emitUi(directive) {
          const directiveId = randomUUID();
          const checked = UiDirective.parse({ ...directive, directive_id: directiveId });
          await appendEvent(redis, owner.conversationId, { type: "ui.directive", data: checked });
          return directiveId;
        },
      };
      let output: string | undefined;
      try {
        output = JSON.stringify(await tool.run(owner, params.arguments ?? {}, ctx));
      } catch {
        // 工具的原始错误可能带有受限数据。
      }
      const ok = output !== undefined;
      await store.audit(runId, seq, auditName, ok);
      await appendEvent(redis, owner.conversationId, {
        type: "tool.finished",
        data: { call_id: callId, tool: auditName, ok, summary: ok ? "工具已完成" : "工具调用失败" },
      });
      return output === undefined ? result("工具调用失败", true) : result(output);
    });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    try {
      return await transport.handleRequest(c.req.raw);
    } finally {
      await server.close();
    }
  });
  return gateway;
}
