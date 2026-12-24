/**
 * 跨进程的 AI 工具（13 第 5.3 节）。提供方用 createToolApi 把本进程的工具挂到
 * /internal/tools；agent 用 remoteTools 把它们当本地工具用，卡片由 agent 推进对话。
 */
import { randomUUID } from "node:crypto";
import type { TOOL_INTERNAL, InternalApi } from "@jiaoji/schema";
import { AppError } from "@jiaoji/service-kit";
import type { AgentTool, ToolContext } from "./tool-types";

export function createToolApi(tools: AgentTool[]): InternalApi<typeof TOOL_INTERNAL> {
  return {
    async list() {
      return {
        tools: tools.map(({ namespace, auditName, definition }) => ({
          namespace,
          auditName,
          definition,
        })),
      };
    },
    async call({ owner, namespace, name, input }) {
      const tool = tools.find(
        (entry) => entry.namespace === namespace && entry.definition.name === name,
      );
      if (!tool) throw new AppError("not_found", "没有这个工具");
      const directives: unknown[] = [];
      const placeholders: string[] = [];
      const output = await tool.run(owner, input, {
        async emitUi(directive) {
          directives.push(directive);
          const placeholder = `pending-${randomUUID()}`;
          placeholders.push(placeholder);
          return placeholder;
        },
      });
      return { output: { value: output, placeholders }, directives };
    },
  };
}

/** 把另一个进程执行的结果落到本轮对话：推送它带回的卡片，并把占位编号换成真实编号 */
export async function deliverToolResult(
  result: { output?: unknown; directives: unknown[] },
  ctx: ToolContext,
): Promise<unknown> {
  const { value, placeholders } = result.output as { value: unknown; placeholders: string[] };
  let text = JSON.stringify(value ?? null);
  for (const [index, directive] of result.directives.entries()) {
    const id = await ctx.emitUi(directive as Parameters<ToolContext["emitUi"]>[0]);
    text = text.replaceAll(placeholders[index]!, id);
  }
  return JSON.parse(text) as unknown;
}

type Listed = Awaited<ReturnType<InternalApi<typeof TOOL_INTERNAL>["list"]>>["tools"][number];

function remoteTool(api: InternalApi<typeof TOOL_INTERNAL>, listed: Listed): AgentTool {
  const { namespace, auditName } = listed;
  const definition = listed.definition as AgentTool["definition"];
  return {
    namespace,
    auditName,
    definition,
    async run(owner, input, ctx) {
      if (!ctx) throw new Error("这个工具需要网关提供的运行环境（ctx）");
      const result = await api.call({ owner, namespace, name: definition.name, input });
      return deliverToolResult(result, ctx);
    },
  };
}

/**
 * 从几个服务收集工具。第一次用到时才去问，之后缓存一分钟；某个服务暂时问不到，
 * 就沿用它上次的清单，从没问到过就先不提供它的工具，不影响别的服务。
 */
export function remoteTools(
  sources: InternalApi<typeof TOOL_INTERNAL>[],
  { ttlMs = 60_000, now = () => Date.now() } = {},
): () => Promise<AgentTool[]> {
  const cache = sources.map(() => ({ at: -Infinity, tools: [] as AgentTool[] }));
  return async () => {
    const lists = await Promise.all(
      sources.map(async (api, index) => {
        const entry = cache[index]!;
        if (now() - entry.at < ttlMs) return entry.tools;
        try {
          const { tools } = await api.list({});
          entry.tools = tools.map((listed) => remoteTool(api, listed));
          entry.at = now();
        } catch (error) {
          console.warn("取工具清单失败", error instanceof Error ? error.message : "未知错误");
        }
        return entry.tools;
      }),
    );
    return lists.flat();
  };
}
