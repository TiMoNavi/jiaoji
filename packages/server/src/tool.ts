import { toJsonSchema, toMcpToolName } from "@jiaoji/schema";
import type { ToolDefinition } from "@jiaoji/schema";
import type { AgentTool, Delegation, ToolContext } from "./tool-types";

/** 把契约里的一个工具（参数校验、名称、描述）包成网关能挂载的 AgentTool */
export function agentTool(
  contract: ToolDefinition,
  run: (owner: Delegation, input: unknown, ctx: ToolContext) => Promise<unknown>,
): AgentTool {
  return {
    namespace: contract.namespace,
    auditName: contract.name,
    definition: {
      name: toMcpToolName(contract.name),
      description: contract.description,
      inputSchema: { ...toJsonSchema(contract.input, "input"), type: "object" as const },
    },
    run: async (owner, input, ctx) => {
      if (!ctx) throw new Error("这个工具需要网关提供的运行环境（ctx）");
      return run(owner, input, ctx);
    },
  };
}
