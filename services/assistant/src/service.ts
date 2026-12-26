/**
 * 助手服务（17 第 3 节）：每场活动的助手配置、授权检查、转发调用。
 * 它不碰对话内容和业务数据；某个人能看到什么，仍由数据所在的服务判断。
 */
import type { Db } from "@jiaoji/db";
import {
  ASSISTANT_BASE_TOOLS,
  AssistantPreset,
  CAPABILITIES,
  capabilityOfTool,
  contractToolName,
  Uuid,
  type ASSISTANT_INTERNAL,
  type AssistantBinding,
  type AssistantConfig,
  type Capability,
  type SIGNUP_INTERNAL,
  type EventAssistants,
  type InternalApi,
  type SaveAssistant,
} from "@jiaoji/schema";
import { AppError, createToolApi, redactContacts, type ToolSource } from "@jiaoji/server";
import { and, eq } from "drizzle-orm";
import { assistants, capabilityCalls } from "./db";
import { composeInstructions, PRESETS } from "./presets";

type Row = typeof assistants.$inferSelect;
type Loaded = AssistantConfig & { ref: string; customized: boolean };

export interface AssistantDependencies {
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "matchEvent" | "role">;
  /** 各服务提供的工具，未经授权检查 */
  tools: ToolSource;
  clock?: () => Date;
  /** 测试用：换一份能力目录 */
  registry?: readonly Capability[];
}

const PRESET_REF = "preset:";

function defaults(preset: AssistantPreset): Loaded {
  const { name, audience, capabilities } = PRESETS[preset];
  return {
    ref: `${PRESET_REF}${preset}`,
    customized: false,
    preset,
    audience,
    name,
    instructions: "",
    capabilities: [...capabilities],
    enabled: true,
    version: 0,
  };
}

function loaded(row: Row): Loaded {
  const preset = AssistantPreset.parse(row.preset);
  return {
    ref: row.id,
    customized: true,
    preset,
    audience: PRESETS[preset].audience,
    name: row.name,
    instructions: row.instructions,
    capabilities: row.capabilities,
    enabled: row.enabled,
    version: row.version,
  };
}

const configOf = ({ ref: _ref, customized: _customized, ...config }: Loaded): AssistantConfig =>
  config;

function runtimeFor(db: Db, dependencies: AssistantDependencies) {
  const { signups, tools, clock = () => new Date(), registry = CAPABILITIES } = dependencies;
  const load = typeof tools === "function" ? tools : async () => tools;
  return { db, signups, clock, registry, load };
}

type AssistantRuntime = ReturnType<typeof runtimeFor>;
type AssistantApi = InternalApi<typeof ASSISTANT_INTERNAL>;

/** 这场活动现在生效的配置；没改过就是模板默认值 */
async function current(db: Db, eventId: string | null, preset: AssistantPreset): Promise<Loaded> {
  if (!eventId) return defaults(preset);
  const [row] = await db
    .select()
    .from(assistants)
    .where(and(eq(assistants.eventId, eventId), eq(assistants.preset, preset)));
  return row ? loaded(row) : defaults(preset);
}

/** 对话中途主办方改了配置，下一次调用就按新的算，所以每次都重新读 */
async function bound(db: Db, { ref, event_id }: AssistantBinding): Promise<Loaded | null> {
  if (ref.startsWith(PRESET_REF)) {
    const preset = AssistantPreset.safeParse(ref.slice(PRESET_REF.length));
    return preset.success ? current(db, event_id, preset.data) : null;
  }
  if (!event_id || !Uuid.safeParse(ref).success) return null;
  const [row] = await db
    .select()
    .from(assistants)
    .where(and(eq(assistants.id, ref), eq(assistants.eventId, event_id)));
  return row ? loaded(row) : null;
}

async function requireOrganizer(
  signups: AssistantDependencies["signups"],
  userId: string,
  eventId: string,
) {
  const { role } = await signups.role({ event_id: eventId, user_id: userId });
  if (!role) throw new AppError("not_found", "活动不存在");
  if (role !== "organizer") throw new AppError("forbidden", "只有主办方能设置助手");
}

/** 不能执行时返回原因；能执行返回 null */
async function refusal(
  { db, signups }: AssistantRuntime,
  binding: AssistantBinding,
  userId: string,
  capability: Capability,
): Promise<string | null> {
  const assistant = await bound(db, binding);
  if (!assistant?.enabled) return "这个助手已经关闭";
  if (
    capability.audience !== assistant.audience ||
    !assistant.capabilities.includes(capability.name)
  )
    return `这个助手没有开放“${capability.label}”`;
  if (!binding.event_id) {
    // 还没参加任何活动：主办方能力一律不行；其余交给工具自己说明“没有活动”
    return capability.audience === "organizer" ? "只有主办方能使用" : null;
  }
  const { role } = await signups.role({ event_id: binding.event_id, user_id: userId });
  if (!role) return "你不在这场活动里";
  if (capability.audience === "organizer") return role === "organizer" ? null : "只有主办方能使用";
  // 参与者的工具按“当前活动”查数据。回答到一半换了活动，就不能再用旧活动的授权去查新活动
  const now = await signups.matchEvent({ user_id: userId });
  return now.event_id === binding.event_id ? null : "你已经切换到另一场活动，请重新提问";
}

function resolveAssistant({ db, signups, registry }: AssistantRuntime): AssistantApi["resolve"] {
  return async function resolve({ user_id, preset }) {
    const { event_id } = await signups.matchEvent({ user_id });
    const assistant = await current(db, event_id, preset);
    const { rules, skill } = PRESETS[assistant.preset];
    return {
      assistant: {
        ref: assistant.ref,
        event_id,
        enabled: assistant.enabled,
        customized: assistant.customized,
        name: assistant.name,
        instructions: composeInstructions(rules, assistant.instructions),
        skill,
        tools: [
          ...registry
            .filter(
              (capability) =>
                capability.audience === assistant.audience &&
                assistant.capabilities.includes(capability.name),
            )
            .flatMap((capability) => capability.tools),
          ...ASSISTANT_BASE_TOOLS,
        ],
      },
    };
  };
}

function callRecorder(
  { db, clock }: AssistantRuntime,
  started: Date,
  { ref, event_id, owner }: Parameters<AssistantApi["call"]>[0],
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

function callCapability(runtime: AssistantRuntime): AssistantApi["call"] {
  const { clock, registry, load } = runtime;
  return async function call(request) {
    const { ref, event_id, owner, namespace, name, input } = request;
    const started = clock();
    const tool = contractToolName(namespace, name);
    const capability = tool && capabilityOfTool(tool, registry);
    if (!tool || !capability) throw new AppError("not_found", "没有这项能力");
    const record = callRecorder(runtime, started, request, capability, tool);
    const denied = await refusal(runtime, { ref, event_id }, owner.userId, capability);
    if (denied) {
      await record("denied");
      return { denied, output: null, directives: [] };
    }
    try {
      const result = await createToolApi(await load()).call({ owner, namespace, name, input });
      await record("ok");
      return { denied: null, ...result };
    } catch (error) {
      await record("failed");
      throw error;
    }
  };
}

async function listAssistants(
  { db, signups, load, registry }: AssistantRuntime,
  userId: string,
  eventId: string,
): Promise<EventAssistants> {
  await requireOrganizer(signups, userId, eventId);
  const provided = new Set(
    (await load()).map(({ namespace, definition }) => contractToolName(namespace, definition.name)),
  );
  const configs = await Promise.all(
    AssistantPreset.options.map(async (preset) => configOf(await current(db, eventId, preset))),
  );
  return {
    event_id: eventId,
    assistants: configs,
    capabilities: registry.map(({ tools: names, ...capability }) => ({
      ...capability,
      available: names.every((tool) => provided.has(tool)),
    })),
  };
}

function savedValues(
  { registry, clock }: AssistantRuntime,
  preset: AssistantPreset,
  input: SaveAssistant,
) {
  const { audience } = PRESETS[preset];
  const wanted = new Set(input.capabilities);
  // 按目录的顺序存，同一组勾选总是同一份配置
  const capabilities = registry.filter((capability) => wanted.has(capability.name));
  if (
    capabilities.length !== wanted.size ||
    capabilities.some((capability) => capability.audience !== audience)
  ) {
    throw new AppError("validation_failed", "有不能给这个助手用的能力，请刷新后重新勾选");
  }
  if (redactContacts(`${input.name}\n${input.instructions}`).items.length) {
    throw new AppError("validation_failed", "名称和说明里不能写手机号、邮箱或微信号");
  }
  return {
    name: input.name,
    instructions: input.instructions,
    capabilities: capabilities.map((capability) => capability.name),
    enabled: input.enabled,
    updatedAt: clock(),
  };
}

async function saveAssistant(
  runtime: AssistantRuntime,
  userId: string,
  eventId: string,
  preset: AssistantPreset,
  input: SaveAssistant,
): Promise<AssistantConfig> {
  const { db, signups } = runtime;
  await requireOrganizer(signups, userId, eventId);
  const values = savedValues(runtime, preset, input);
  const [row] =
    input.version === 0
      ? await db
          .insert(assistants)
          .values({ ...values, eventId, preset, version: 1 })
          .onConflictDoNothing()
          .returning()
      : await db
          .update(assistants)
          .set({ ...values, version: input.version + 1 })
          .where(
            and(
              eq(assistants.eventId, eventId),
              eq(assistants.preset, preset),
              eq(assistants.version, input.version),
            ),
          )
          .returning();
  if (!row) throw new AppError("conflict", "助手设置刚被改过，请刷新后再保存");
  return configOf(loaded(row));
}

export function createAssistantService(db: Db, dependencies: AssistantDependencies) {
  const runtime = runtimeFor(db, dependencies);
  const api: AssistantApi = { resolve: resolveAssistant(runtime), call: callCapability(runtime) };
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
