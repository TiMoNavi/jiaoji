import { contractToolName, type Capability } from "@jiaoji/schema";
import type { AgentTool } from "@jiaoji/server";
import type { AssistantRuntime } from "./runtime";

function providedTools(providers: AgentTool[]) {
  return new Set(
    providers.map(({ namespace, definition }) => contractToolName(namespace, definition.name)),
  );
}

export async function availableCapabilities(runtime: AssistantRuntime, eventId: string) {
  const [{ kinds }, providers] = await Promise.all([
    runtime.activities.enabledKinds({ event_id: eventId }),
    runtime.load(),
  ]);
  const available = new Set<string>();
  const provided = providedTools(providers);
  for (const capability of runtime.registry) {
    const from = capability.sources;
    if (from && !from.some((kind) => kinds.includes(kind))) continue;
    if (capability.tools.every((name) => provided.has(name))) available.add(capability.name);
  }
  return { available, providers, kinds: [...new Set(kinds)].sort() };
}

export function activityQuery(capability: Capability) {
  return capability.name.startsWith("event.") || capability.name.startsWith("activity.");
}
