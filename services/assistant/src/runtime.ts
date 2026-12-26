import type { Db } from "@jiaoji/db";
import {
  CAPABILITIES,
  type ACTIVITY_INTERNAL,
  type ASSISTANT_INTERNAL,
  type Capability,
  type InternalApi,
  type PROFILE_INTERNAL,
  type SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import type { ToolSource } from "@jiaoji/server";

export interface AssistantDependencies {
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "matchEvent" | "currentEvent" | "standing">;
  activities: Pick<InternalApi<typeof ACTIVITY_INTERNAL>, "enabledKinds">;
  profiles: Pick<InternalApi<typeof PROFILE_INTERNAL>, "publishedUserIds">;
  tools: ToolSource;
  clock?: () => Date;
  registry?: readonly Capability[];
}

export function runtimeFor(db: Db, dependencies: AssistantDependencies) {
  const { tools, clock = () => new Date(), registry = CAPABILITIES } = dependencies;
  const load = typeof tools === "function" ? tools : async () => tools;
  return { ...dependencies, db, clock, registry, load };
}

export type AssistantRuntime = ReturnType<typeof runtimeFor>;
export type AssistantApi = InternalApi<typeof ASSISTANT_INTERNAL>;
export type AssistantRequest = Parameters<AssistantApi["call"]>[0];
