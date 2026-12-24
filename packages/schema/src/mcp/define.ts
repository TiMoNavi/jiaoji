/**
 * MCP 工具契约。每个工具的输入和输出都用 zod 定义一份，同时用于：
 * API 服务的参数校验（10 的 MCP 网关）、导出给 LibreChat 的 JSON Schema、Skill 文档。
 *
 * 命名：`<namespace>.<name>`，namespace ∈ profile | material | ui | event | activity | match。
 * 传给 MCP SDK 时，工具名中的 "." 可按需转换为 "_"（见 toMcpToolName）。
 */
import type { z } from "zod";

export type ToolNamespace = "profile" | "material" | "ui" | "event" | "activity" | "match";

export interface ToolDefinition<I extends z.ZodType = z.ZodType, O extends z.ZodType = z.ZodType> {
  name: `${ToolNamespace}.${string}`;
  namespace: ToolNamespace;
  /** 给模型看的说明（中文） */
  description: string;
  input: I;
  output: O;
  /**
   * stable：已定；placeholder：只占位，参数会由负责的任务（30、41）细化。
   */
  status: "stable" | "placeholder";
  /** ui.* 工具只发出前端指令，不改数据 */
  sideEffect: "none" | "draft" | "ui";
}

export function defineTool<I extends z.ZodType, O extends z.ZodType>(
  def: ToolDefinition<I, O>,
): ToolDefinition<I, O> {
  const [ns] = def.name.split(".");
  if (ns !== def.namespace) throw new Error(`工具 ${def.name} 的 namespace 不一致`);
  return def;
}

/** MCP 工具名不允许 "." 的客户端使用：profile.propose → profile_propose */
export function toMcpToolName(name: string): string {
  return name.replace(/\./g, "_");
}
