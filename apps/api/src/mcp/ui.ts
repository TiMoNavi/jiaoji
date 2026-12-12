/**
 * ui.* 工具的通用实现：只向对话里推一个前端指令（生成式 UI），不改数据（02 第 5 节、05 第 3 节）。
 * 用户在卡片上的选择，会作为下一条用户消息回到对话里。
 *
 * 需要读数据的 ui 工具（ui.show_people、ui.open_person）在 match 模块里，因为卡片内容由服务端按权限生成。
 */
import {
  uiAskChoice,
  uiFocusBlock,
  uiOpenAssessment,
  uiOpenContactSettings,
  uiRequestUpload,
  toJsonSchema,
  toMcpToolName,
} from "@jiaoji/schema";
import type { ToolDefinition } from "@jiaoji/schema";
import type { AgentTool } from "./gateway";

export function agentTool(contract: ToolDefinition, run: AgentTool["run"]): AgentTool {
  return {
    namespace: contract.namespace,
    auditName: contract.name,
    definition: {
      name: toMcpToolName(contract.name),
      description: contract.description,
      inputSchema: { ...toJsonSchema(contract.input, "input"), type: "object" },
    },
    run,
  };
}

/** 这些 ui 工具的参数就是前端指令的参数，校验后原样推出去 */
const SIMPLE = [
  uiRequestUpload,
  uiAskChoice,
  uiOpenAssessment,
  uiOpenContactSettings,
  uiFocusBlock,
];

export function createSimpleUiTools(): AgentTool[] {
  return SIMPLE.map((contract) =>
    agentTool(contract, async (_owner, input, ctx) => {
      const args = contract.input.parse(input);
      const directive_id = await ctx.emitUi({ tool: contract.name, args } as never);
      return { directive_id, delivered: true };
    }),
  );
}
