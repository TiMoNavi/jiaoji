import { ACTIVITY_TOOLS } from "./activity";
import type { ToolDefinition, ToolNamespace } from "./define";
import { MATERIAL_TOOLS } from "./material";
import { EVENT_TOOLS } from "./event";
import { MATCH_TOOLS } from "./match";
import { PROFILE_TOOLS } from "./profile";
import { UI_TOOLS } from "./ui";

export * from "./activity";
export * from "./define";
export * from "./event";
export * from "./match";
export * from "./material";
export * from "./placeholders";
export * from "./profile";
export * from "./ui";

/** 全部 MCP 工具，按 namespace 分组 */
export const TOOLS_BY_NAMESPACE: Record<ToolNamespace, readonly ToolDefinition[]> = {
  profile: PROFILE_TOOLS,
  material: MATERIAL_TOOLS,
  ui: UI_TOOLS,
  event: EVENT_TOOLS,
  activity: ACTIVITY_TOOLS,
  match: MATCH_TOOLS,
};

export const ALL_TOOLS: readonly ToolDefinition[] = Object.values(TOOLS_BY_NAMESPACE).flat();

export function getTool(name: string): ToolDefinition | undefined {
  return ALL_TOOLS.find((t) => t.name === name);
}
