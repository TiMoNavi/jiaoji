import {
  ASSISTANT_BASE_TOOLS,
  type AssistantBinding,
  type Capability,
  type ResolvedAssistant,
} from "@jiaoji/schema";
import type { AgentTool } from "@jiaoji/server";
import { activityQuery, availableCapabilities } from "./capabilities";
import { composeInstructions, PRESETS } from "./presets";
import type { AssistantApi, AssistantRuntime } from "./runtime";
import { bound, presetRef, type Loaded } from "./settings";

type Access = {
  assistant: ResolvedAssistant;
  providers: AgentTool[];
};

function unavailable(binding: AssistantBinding, denied: string, revision?: string): Access {
  const { ref, event_id, purpose } = binding;
  return {
    providers: [],
    assistant: {
      ref,
      event_id,
      purpose,
      denied,
      revision,
      reviewable: revision !== undefined,
      enabled: false,
      customized: false,
      name: "",
      instructions: "",
      tools: [],
      skill: null,
    },
  };
}

function entry(config: Loaded, binding: AssistantBinding, allowed: Capability[], revision: string) {
  const { rules, skill } = PRESETS[config.preset];
  const general = binding.purpose === "activity";
  return {
    ref: config.ref,
    event_id: binding.event_id,
    purpose: binding.purpose,
    enabled: true,
    reviewable: true,
    revision,
    customized: config.customized || general || allowed.length !== config.capabilities.length,
    name: general && !config.customized ? "活动问答" : config.name,
    instructions: composeInstructions(
      general ? "只回答本场开放的活动问题，不查询或推荐人员。" : rules,
      config.instructions,
    ),
    skill: general ? null : skill,
    tools: [...allowed.flatMap((capability) => capability.tools), ...ASSISTANT_BASE_TOOLS],
  };
}

async function eligibility(
  { signups, profiles }: AssistantRuntime,
  eventId: string,
  userId: string,
  purpose: AssistantBinding["purpose"],
) {
  const { standing } = await signups.standing({ event_id: eventId, user_id: userId });
  if (!standing) return { denied: "你不在这场活动里" };
  if (purpose !== "activity") {
    const { ids } = await profiles.publishedUserIds({ ids: [userId] });
    if (!ids.includes(userId)) return { denied: "请先发布画像，再来找人" };
  }
  const { event_id } = await signups.currentEvent({ user_id: userId });
  if (event_id && event_id !== eventId) return { denied: "你已经切换到另一场活动，请重新提问" };
  return { role: standing.role, ended: !event_id };
}

export async function access(
  runtime: AssistantRuntime,
  binding: AssistantBinding,
  userId: string,
): Promise<Access> {
  const { event_id, purpose } = binding;
  if (!event_id) return unavailable(binding, "请先加入一场活动");
  const { available, providers, kinds } = await availableCapabilities(runtime, event_id);
  const status = await eligibility(runtime, event_id, userId, purpose);
  // 最后读一遍配置，避免拉取提供方清单的等待期间，主办方已关掉能力。
  const config = await bound(runtime.db, binding);
  if (!config?.enabled) return unavailable(binding, "这个助手已经关闭");
  if (status.denied) return unavailable(binding, status.denied);
  if (config.audience === "organizer" && status.role !== "organizer") {
    return unavailable(binding, "只有主办方能使用");
  }
  const allowed = runtime.registry.filter(
    (capability) =>
      capability.audience === config.audience &&
      config.capabilities.includes(capability.name) &&
      available.has(capability.name) &&
      (purpose !== "activity" || activityQuery(capability)),
  );
  if (purpose === "people" && !allowed.some((item) => item.name === "people.find")) {
    return unavailable(binding, "这场活动暂未开放对话找人，请返回活动查看其他功能");
  }
  if (!allowed.length) return unavailable(binding, "这场活动暂时没有可用的助手功能");
  const revision = [config.version, ...kinds, ...allowed.map((item) => item.name)].join(":");
  if (status.ended) return unavailable(binding, "这场活动已结束，只能回顾已有对话", revision);
  return { assistant: entry(config, binding, allowed, revision), providers };
}

export function resolveAssistant(runtime: AssistantRuntime): AssistantApi["resolve"] {
  return async function resolve({ user_id, preset, purpose }) {
    const { event_id } = await runtime.signups.matchEvent({ user_id });
    const binding = { ref: presetRef(preset), event_id, purpose };
    const { assistant } = await access(runtime, binding, user_id);
    return { assistant };
  };
}
