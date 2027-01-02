import type { Db } from "@jiaoji/db";
import {
  AssistantPreset,
  Uuid,
  type AssistantBinding,
  type AssistantConfig,
  type EventAssistants,
  type SaveAssistant,
} from "@jiaoji/schema";
import { AppError, redactContacts } from "@jiaoji/server";
import { and, eq } from "drizzle-orm";
import { assistants } from "./db";
import { PRESETS } from "./presets";
import { availableCapabilities, prerequisites } from "./capabilities";
import type { AssistantDependencies, AssistantRuntime } from "./runtime";

type Row = typeof assistants.$inferSelect;
export type Loaded = AssistantConfig & { ref: string; customized: boolean };

const PRESET_REF = "preset:";

export const presetRef = (preset: AssistantPreset) => `${PRESET_REF}${preset}`;

function defaults(preset: AssistantPreset): Loaded {
  const { name, audience, capabilities } = PRESETS[preset];
  return {
    ref: presetRef(preset),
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
export async function bound(db: Db, { ref, event_id }: AssistantBinding): Promise<Loaded | null> {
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
  const { standing } = await signups.standing({ event_id: eventId, user_id: userId });
  if (!standing) throw new AppError("not_found", "活动不存在");
  if (standing.role !== "organizer") throw new AppError("forbidden", "只有主办方能设置助手");
}

export async function listAssistants(
  runtime: AssistantRuntime,
  userId: string,
  eventId: string,
): Promise<EventAssistants> {
  const { db, registry, signups } = runtime;
  await requireOrganizer(signups, userId, eventId);
  const { available, kinds } = await availableCapabilities(runtime, eventId);
  const configs = await Promise.all(
    AssistantPreset.options.map(async (preset) => configOf(await current(db, eventId, preset))),
  );
  await requireOrganizer(signups, userId, eventId);
  return {
    event_id: eventId,
    assistants: configs.map((config) => ({
      ...config,
      capabilities: config.capabilities.filter((name) => available.has(name)),
    })),
    capabilities: registry.map((capability) => {
      const { name, label, description, audience, effect } = capability;
      const requiresAny = prerequisites(capability, kinds, available);
      return {
        name,
        label,
        description,
        audience,
        effect,
        available: available.has(name) && requiresAny?.length !== 0,
        ...(requiresAny?.length ? { requiresAny } : {}),
      };
    }),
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

async function checkedValues(
  runtime: AssistantRuntime,
  eventId: string,
  preset: AssistantPreset,
  input: SaveAssistant,
) {
  const values = savedValues(runtime, preset, input);
  // 提供能力的服务暂时离线时，主办方仍须能马上关掉整个助手。
  if (!input.enabled) return values;
  const { available } = await availableCapabilities(runtime, eventId);
  if (values.capabilities.some((name) => !available.has(name))) {
    throw new AppError("validation_failed", "有板块未开启或工具不可用，请刷新后重新勾选");
  }
  return values;
}

export async function saveAssistant(
  runtime: AssistantRuntime,
  userId: string,
  eventId: string,
  preset: AssistantPreset,
  input: SaveAssistant,
): Promise<AssistantConfig> {
  const { db, signups } = runtime;
  await requireOrganizer(signups, userId, eventId);
  const values = await checkedValues(runtime, eventId, preset, input);
  await requireOrganizer(signups, userId, eventId);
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
