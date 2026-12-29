/**
 * 管理者的开关、入场与画像资格、工具实际可用性共同约束每次调用。
 * 工具的提供方仍按提问人本人权限裁剪内容。
 */
import type { Db } from "@jiaoji/db";
import {
  blockDefinition,
  capabilityOfTool,
  contractToolName,
  type AssistantConfig,
  type AssistantPreset,
  type Capability,
  type EventAssistants,
  type SaveAssistant,
} from "@jiaoji/schema";
import { AppError, createToolApi } from "@jiaoji/server";
import { capabilityCalls } from "./db";
import { access, homeAccess, resolveAssistant } from "./access";
import { permittedInput, permittedOutput } from "./result";
import {
  runtimeFor,
  type AssistantApi,
  type AssistantDependencies,
  type AssistantRequest,
  type AssistantRuntime,
} from "./runtime";
import { listAssistants, saveAssistant } from "./settings";

export type { AssistantDependencies } from "./runtime";

function callRecorder(
  { db, clock }: AssistantRuntime,
  started: Date,
  { ref, event_id, owner }: AssistantRequest,
  capability: Capability,
  tool: string,
) {
  return async (outcome: "ok" | "denied" | "failed") => {
    const now = clock();
    await db
      .insert(capabilityCalls)
      .values({
        assistant: ref,
        eventId: event_id,
        conversationId: owner.conversationId,
        capability: capability.name,
        tool,
        outcome,
        durationMs: now.getTime() - started.getTime(),
        createdAt: now,
      })
      // 记录写不进去不影响本次对话
      .catch(() => console.warn("能力调用记录写入失败"));
  };
}

function approvedSources(grants: Capability[], name: string) {
  const sources = grants.find((item) => item.name === name)?.sources;
  if (!sources) return;
  // 关联板块也必须已开放且主办方允许读取。实际字段仍由目标工具的声明裁剪。
  const needs = new Set(sources.flatMap((kind) => Object.values(blockDefinition(kind).needs)));
  const linked = grants
    .flatMap((item) => item.sources ?? [])
    .filter((kind) => blockDefinition(kind).provides.some((resource) => needs.has(resource)));
  return [...new Set([...sources, ...linked])];
}

async function allowed(
  runtime: AssistantRuntime,
  request: AssistantRequest,
  capability: Capability,
  tool: string,
) {
  const { assistant, providers, grants } = await access(runtime, request, request.owner.userId);
  if (
    (request.selected_event && !request.revision) ||
    (request.revision &&
      (request.selected_event || assistant.enabled) &&
      request.revision !== assistant.revision)
  ) {
    return { denied: "本场授权已变化，请重新打开助手", providers: [], revision: undefined };
  }
  if (tool === "ui.show_skills" && !assistant.tools.includes("match.find"))
    return { denied: "本场未开放找人，暂时无法显示图表", providers: [], revision: undefined };
  const denied = assistant.tools.includes(tool)
    ? null
    : (assistant.denied ?? `这个助手没有开放“${capability.label}”`);
  const sources = approvedSources(grants, capability.name);
  return { denied, providers, revision: assistant.revision, sources };
}

function verifiedRequest({ owner, event_id, purpose, selected_event }: AssistantRequest) {
  return (
    owner.activitySources === undefined &&
    owner.conversation === undefined &&
    (!selected_event || !!(owner.eventId && purpose)) &&
    (owner.eventId === undefined || owner.eventId === event_id)
  );
}

function callCapability(runtime: AssistantRuntime): AssistantApi["call"] {
  return async function call(request) {
    const { owner, namespace, name, input } = request;
    const started = runtime.clock();
    const tool = contractToolName(namespace, name);
    const capability = tool && capabilityOfTool(tool, runtime.registry);
    if (!tool || !capability) throw new AppError("not_found", "没有这项能力");
    const record = callRecorder(runtime, started, request, capability, tool);
    const refuse = async (denied: string) => {
      await record("denied");
      return { denied, output: null, directives: [] };
    };
    try {
      if (!verifiedRequest(request)) return refuse("本次委派与活动不一致，请重新打开助手");
      const before = await allowed(runtime, request, capability, tool);
      if (before.denied) return refuse(before.denied);
      if (!permittedInput(tool, input)) return refuse("请从本场对话选择成员，发送和同意请本人操作");
      const provider = createToolApi(before.providers);
      const actor = before.sources
        ? { ...owner, eventId: request.event_id!, activitySources: [...before.sources] }
        : owner;
      const result = await provider.call({ owner: actor, namespace, name, input });
      const after = await allowed(runtime, request, capability, tool);
      if (after.denied) return refuse(after.denied);
      if (before.revision !== after.revision) return refuse("助手设置有变，请重新提问");
      if (!permittedOutput(tool, request, result)) return refuse("助手不能执行这个操作");
      await record("ok");
      return { denied: null, ...result };
    } catch (error) {
      await record("failed");
      throw error;
    }
  };
}

export function createAssistantService(db: Db, dependencies: AssistantDependencies) {
  const runtime = runtimeFor(db, dependencies);
  const api: AssistantApi = {
    resolve: resolveAssistant(runtime),
    call: callCapability(runtime),
    matchEnabled: homeAccess(runtime),
  };
  return {
    api,
    async list(userId: string, eventId: string): Promise<EventAssistants> {
      return listAssistants(runtime, userId, eventId);
    },
    async save(
      userId: string,
      eventId: string,
      preset: AssistantPreset,
      input: SaveAssistant,
    ): Promise<AssistantConfig> {
      return saveAssistant(runtime, userId, eventId, preset, input);
    },
  };
}

export type AssistantService = ReturnType<typeof createAssistantService>;
