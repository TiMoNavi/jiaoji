import {
  blockDefinition,
  contractToolName,
  type Capability,
  type ActivityKind,
} from "@jiaoji/schema";
import type { AgentTool } from "@jiaoji/server";
import type { AssistantRuntime } from "./runtime";

function providedTools(providers: AgentTool[]) {
  return new Set(
    providers.map(({ namespace, definition }) => contractToolName(namespace, definition.name)),
  );
}

export async function availableCapabilities(runtime: AssistantRuntime, eventId: string) {
  const [{ kinds, entrances }, providers] = await Promise.all([
    runtime.activities.enabledKinds({ event_id: eventId }),
    runtime.load(),
  ]);
  const available = new Set<string>();
  const provided = providedTools(providers);
  for (const capability of runtime.registry) {
    if (entrances?.people === false && capability.name.startsWith("people.")) continue;
    const from = capability.sources;
    if (from && !from.some((kind) => kinds.includes(kind))) continue;
    if (capability.tools.every((name) => provided.has(name))) available.add(capability.name);
  }
  return { available, providers, entrances, kinds: [...new Set(kinds)].sort() };
}

export function activityQuery(capability: Capability) {
  return capability.name.startsWith("event.") || capability.name.startsWith("activity.");
}

/** 每个板块的第一项控制该来源。共用查询只要还有一个获准的来源，就能继续提供。 */
export function mainPermission(kind: ActivityKind) {
  return blockDefinition(kind).ai[0]?.capability;
}

export function prerequisites(
  capability: Capability,
  kinds: ActivityKind[],
  available: Set<string>,
) {
  const primary = capability.sources
    ?.filter((kind) => kinds.includes(kind))
    .map(mainPermission)
    .filter((key): key is string => !!key && available.has(key));
  if (!primary || primary.includes(capability.name)) return;
  return [...new Set(primary)];
}
