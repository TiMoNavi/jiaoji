import { blockDefinition, type ActivityView } from "@jiaoji/schema";
import { moduleOf } from "./service/states";
import { availableToAssistant } from "./opening";

/** 上游仍须验证本场授权。这里额外限制可用时间、已声明的工具和可返回的字段。 */
export function assistantData(items: ActivityView[], tool: string, now: Date, personId?: string) {
  const result = new Map<string, unknown[]>();
  for (const item of items) {
    if (!item.open || !availableToAssistant(item.kind, item.config, now)) continue;
    if (!blockDefinition(item.kind).ai.some((access) => access.tool === tool)) continue;
    const values = moduleOf(item.kind).assistantData?.(item, tool, now, personId);
    if (!values) continue;
    for (const [field, list] of Object.entries(values)) {
      result.set(field, [...(result.get(field) ?? []), ...list]);
    }
  }
  return result;
}
