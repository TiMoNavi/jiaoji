import {
  ASSISTANT_BASE_TOOLS,
  Uuid,
  type AssistantBinding,
  type Capability,
  type ResolvedAssistant,
} from "@jiaoji/schema";
import type { AgentTool } from "@jiaoji/server";
import { activityQuery, availableCapabilities, mainPermission } from "./capabilities";
import { composeInstructions, PRESETS } from "./presets";
import type { AssistantApi, AssistantRuntime } from "./runtime";
import { bound, presetRef, type Loaded } from "./settings";

type Access = {
  assistant: ResolvedAssistant;
  providers: AgentTool[];
  grants: Capability[];
};

function unavailable(binding: AssistantBinding, denied: string, revision?: string): Access {
  const { ref, event_id, purpose } = binding;
  return {
    providers: [],
    grants: [],
    assistant: {
      ref,
      event_id,
      purpose,
      selected_event: binding.selected_event,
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
    selected_event: binding.selected_event,
    enabled: true,
    reviewable: true,
    revision,
    customized: config.customized || general || allowed.length !== config.capabilities.length,
    name: config.name,
    instructions: composeInstructions(
      general
        ? "只回答本场开放的活动问题，不查询或推荐人员。找人需已发布画像且本场已开放。"
        : rules,
      config.instructions,
    ),
    skill: general ? null : skill,
    tools: [
      ...new Set([...allowed.flatMap((capability) => capability.tools), ...ASSISTANT_BASE_TOOLS]),
    ].sort(),
  };
}

type EventBinding = AssistantBinding & { event_id: string };
type Capabilities = Awaited<ReturnType<typeof availableCapabilities>>;

async function eligibility(
  { signups, profiles }: AssistantRuntime,
  { event_id: eventId, purpose, selected_event }: EventBinding,
  userId: string,
  entrances: Capabilities["entrances"],
) {
  const { standing } = await signups.standing({
    event_id: eventId,
    user_id: userId,
    verify_event: true,
  });
  if (!standing) return { denied: "你不在这场活动里" };
  const proof = standing.event;
  if (
    (selected_event || proof) &&
    (!proof ||
      proof.id !== eventId ||
      typeof proof.ended !== "boolean" ||
      !Uuid.safeParse(proof.admission_id).success)
  )
    return { denied: "请回到原活动重新核对入场资格" };
  const people = entrances?.people !== false && proof?.entrances?.people !== false;
  const profile = entrances?.profile !== false && proof?.entrances?.profile !== false;
  const published =
    people &&
    purpose !== "activity" &&
    (await profiles.publishedUserIds({ ids: [userId] })).ids.includes(userId);
  const checked = { role: standing.role, published, people, profile };
  if (selected_event && proof)
    return { ...checked, ended: proof.ended, admission: proof.admission_id };
  const { event_id } = await signups.currentEvent({ user_id: userId });
  if (event_id && event_id !== eventId) return { denied: "你已经切换到另一场活动，请重新提问" };
  return { ...checked, ended: !event_id || !!proof?.ended, admission: proof?.admission_id };
}

async function inspect(runtime: AssistantRuntime, binding: EventBinding, userId: string) {
  const capabilities = await availableCapabilities(runtime, binding.event_id);
  const status = await eligibility(runtime, binding, userId, capabilities.entrances);
  // 最后读一遍配置，避免拉取提供方清单的等待期间，主办方已关掉能力。
  const config = await bound(runtime.db, binding);
  return { ...capabilities, status, config, registry: runtime.registry };
}

type Snapshot = Awaited<ReturnType<typeof inspect>>;

function allowedCapabilities(
  { registry, available, kinds }: Snapshot,
  config: Loaded,
  purpose: AssistantBinding["purpose"],
) {
  const selected = registry.filter(
    (capability) =>
      capability.audience === config.audience &&
      config.capabilities.includes(capability.name) &&
      available.has(capability.name) &&
      (purpose !== "activity" || activityQuery(capability)),
  );
  // 第一项是该板块的主权限。进度、个人轨迹等共用工具也要逐个核对来源。
  const enabled = new Set(selected.map((item) => item.name));
  return selected.flatMap((capability): Capability[] => {
    if (!capability.sources) return [capability];
    const sources = capability.sources.filter((kind) => {
      const primary = mainPermission(kind);
      return kinds.includes(kind) && primary && enabled.has(primary);
    });
    return sources.length ? [{ ...capability, sources }] : [];
  });
}

function peopleEnabled(snapshot: Snapshot) {
  const { config, status } = snapshot;
  if (
    !config?.enabled ||
    status.denied !== undefined ||
    status.ended ||
    !status.people ||
    (!status.profile && !status.published)
  )
    return false;
  if (config.audience === "organizer" && status.role !== "organizer") return false;
  return allowedCapabilities(snapshot, config, "people").some(
    (item) => item.name === "people.find" && item.tools.includes("match.find"),
  );
}

function decide(snapshot: Snapshot, binding: AssistantBinding): Access {
  const { providers, kinds, config, status } = snapshot;
  const { purpose } = binding;
  if (!config?.enabled) return unavailable(binding, "这个助手已经关闭");
  if (status.denied !== undefined) return unavailable(binding, status.denied);
  if (purpose !== "activity" && !status.people)
    return unavailable(binding, "这场活动暂未开放对话找人，请返回活动查看其他功能");
  if (purpose !== "activity" && !status.published)
    return unavailable(
      binding,
      status.profile ? "请先发布画像，再来找人" : "请先在个人主页发布画像，再回来找人",
    );
  if (config.audience === "organizer" && status.role !== "organizer") {
    return unavailable(binding, "只有主办方能使用");
  }
  const allowed = allowedCapabilities(snapshot, config, purpose);
  if (purpose === "people" && !allowed.some((item) => item.name === "people.find")) {
    return unavailable(binding, "这场活动暂未开放对话找人，请返回活动查看其他功能");
  }
  if (!allowed.length) return unavailable(binding, "这场活动暂时没有可用的助手功能");
  const revision = [
    ...(status.admission ? [status.admission] : []),
    config.version,
    ...kinds,
    ...allowed.map((item) => item.name),
  ].join(":");
  if (status.ended) return unavailable(binding, "这场活动已结束，只能回顾已有对话", revision);
  return { assistant: entry(config, binding, allowed, revision), providers, grants: allowed };
}

export async function access(
  runtime: AssistantRuntime,
  binding: AssistantBinding,
  userId: string,
): Promise<Access> {
  if (!binding.event_id) return unavailable(binding, "请先加入一场活动");
  const snapshot = await inspect(runtime, { ...binding, event_id: binding.event_id }, userId);
  return decide(snapshot, binding);
}

/** 以同一份入场、发布、工具和配置状态判断两个用途。这里只看能否新提问。 */
export function homeAccess(runtime: AssistantRuntime): AssistantApi["matchEnabled"] {
  return async ({ user_id, event_id, include_activity, selected_event }) => {
    if (!selected_event && (await runtime.signups.matchEvent({ user_id })).event_id !== event_id)
      return include_activity ? { enabled: false, activity: false } : { enabled: false };
    const binding = {
      ref: presetRef("people"),
      event_id,
      selected_event,
      purpose: "people" as const,
    };
    const snapshot = await inspect(runtime, binding, user_id);
    const { assistant } = decide(snapshot, binding);
    const enabled = assistant.enabled && assistant.tools.includes("match.find");
    if (!include_activity) return { enabled };
    const activity = decide(snapshot, { ...binding, purpose: "activity" }).assistant.enabled;
    const { status } = snapshot;
    // 仅供已核实入场者区分“需先发布”和“本场关闭”。不返回新的助手授权。
    if (
      selected_event &&
      status.denied === undefined &&
      !status.ended &&
      status.published === false
    )
      return { enabled, activity, people_enabled: peopleEnabled(snapshot) };
    return { enabled, activity };
  };
}

export function resolveAssistant(runtime: AssistantRuntime): AssistantApi["resolve"] {
  return async function resolve({ user_id, preset, purpose, event_id: requested }) {
    const event_id = requested ?? (await runtime.signups.matchEvent({ user_id })).event_id;
    const binding: AssistantBinding = {
      ref: presetRef(preset),
      event_id,
      purpose,
      ...(requested ? { selected_event: true, purpose: purpose ?? "people" } : {}),
    };
    const { assistant } = await access(runtime, binding, user_id);
    return { assistant };
  };
}
