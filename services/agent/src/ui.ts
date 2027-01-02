/**
 * ui.* 工具的实现（契约见 packages/schema/src/mcp/ui.ts）。
 * 它们只发出前端指令：校验参数，写成 SSE `ui.directive` 事件，由工作台壳渲染成卡片。
 * 不改数据。用户在卡片上的选择，作为下一条用户消息回到对话里。
 */
import { randomUUID } from "node:crypto";
import { toJsonSchema, toMcpToolName, UiDirective, UI_TOOLS } from "@jiaoji/schema";
import { appendEvent } from "./replay";
import type { Redis } from "./replay";
import type { AgentTool } from "@jiaoji/server";

export function createUiTools(redis: Redis): AgentTool[] {
  return UI_TOOLS.map((contract) => ({
    namespace: contract.namespace,
    auditName: contract.name,
    definition: {
      name: toMcpToolName(contract.name),
      description: contract.description,
      inputSchema: { ...toJsonSchema(contract.input, "input"), type: "object" as const },
    },
    async run(owner, input, ctx) {
      const args = contract.input.parse(input);
      const directive = UiDirective.parse({
        directive_id: randomUUID(),
        tool: contract.name,
        args,
      });
      if (ctx) return { directive_id: await ctx.emitUi(directive), delivered: true };
      await appendEvent(redis, owner.conversationId, { type: "ui.directive", data: directive });
      return { directive_id: directive.directive_id, delivered: true };
    },
  }));
}
