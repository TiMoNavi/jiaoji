/** AI 工具的形状：各服务提供，agent 的 MCP 网关挂载（13 第 5.3 节）。 */
import { timingSafeEqual } from "node:crypto";
import type { UiDirective } from "@jiaoji/schema";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";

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

export function sameSecret(supplied: string | undefined, secret: string) {
  if (!supplied) return false;
  const value = Buffer.from(supplied);
  const expected = Buffer.from(secret);
  return value.length === expected.length && timingSafeEqual(value, expected);
}
