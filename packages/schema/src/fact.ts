/**
 * 事实（Fact）：画像的最小内容单位。见 docs/design/08-data-model.md 第 2.2 节、06 第 1–2 节。
 */
import { z } from "zod";
import { AiUse, Audience, IsoDateTime, Uuid } from "./common";
import { FactId } from "./ids";

/**
 * 语义角色（x-role）。匹配卡编译器只认角色，不认积木类型（06 第 2.1 节）。
 * 事实的 role 是它的主角色；积木字段上的 x-role 标注更细的角色。
 */
export const FACT_ROLES = [
  "identity",
  "now",
  "offer",
  "seek",
  "evidence",
  "interest",
  "style",
  "link",
  "none",
] as const;
export const FactRole = z.enum(FACT_ROLES).meta({ id: "FactRole" });
export type FactRole = z.infer<typeof FactRole>;

/** 事实来源的类别（facts.source_kind） */
export const SOURCE_KINDS = [
  "interview",
  "file",
  "link",
  "photo",
  "assessment",
  "user_edit",
] as const;
export const SourceKind = z.enum(SOURCE_KINDS).meta({ id: "SourceKind" });
export type SourceKind = z.infer<typeof SourceKind>;

/**
 * 来源引用（propose 的 src、facts.source_kind + source_ref）。
 * 每条事实都必须能追溯到来源：访谈某轮 / 某文件某页 / 某链接 / 本人编辑。
 */
export const SourceRef = z
  .discriminatedUnion("kind", [
    z.object({
      kind: z.literal("interview"),
      /** 我们自己的 messages.id；访谈当轮的用户消息 */
      messageId: Uuid.optional(),
      /** 会话内轮次序号（messages.seq），没有 messageId 时使用 */
      turn: z.int().nonnegative().optional(),
    }),
    z.object({
      kind: z.literal("file"),
      materialId: Uuid,
      /** 页码或段号，对应 material_chunks.locator */
      page: z.int().positive().optional(),
      chunk: z.int().nonnegative().optional(),
    }),
    z.object({
      kind: z.literal("link"),
      materialId: Uuid.optional(),
      url: z.string().max(2048),
    }),
    z.object({ kind: z.literal("photo"), materialId: Uuid }),
    z.object({ kind: z.literal("assessment"), resultId: Uuid }),
    z.object({ kind: z.literal("user_edit") }),
  ])
  .meta({ id: "SourceRef", description: "事实的出处" });
export type SourceRef = z.infer<typeof SourceRef>;

export const FactStatus = z.enum(["draft", "confirmed", "withdrawn"]).meta({ id: "FactStatus" });
export type FactStatus = z.infer<typeof FactStatus>;

/** 单条事实可读文本的长度上限（08：单条 ≤ 500 字） */
export const FACT_TEXT_MAX = 500;

/**
 * 事实。`data` 必须符合其 `block` 对应积木的 item schema（见 blocks/registry.ts）。
 * `text` 是一句话可读文本，供模型上下文、匹配卡、搜索使用；渲染时以 data 为准。
 */
export const Fact = z
  .object({
    id: FactId,
    role: FactRole,
    /** 归属的积木类型，例如 experience、interests */
    block: z.string().min(1).max(40),
    text: z.string().min(1).max(FACT_TEXT_MAX),
    data: z.record(z.string(), z.unknown()).default({}),
    audience: Audience.default("public"),
    aiUse: z.array(AiUse).default(["build", "match_rank", "match_cite"]),
    /** 非空 = 只属于这场活动（例如本场想找），只在该活动上下文中可见、可用 */
    eventId: Uuid.nullable().default(null),
    source: SourceRef,
    status: FactStatus.default("draft"),
    rev: z.int().positive().default(1),
    updatedAt: IsoDateTime.optional(),
  })
  .meta({ id: "Fact" });
export type Fact = z.infer<typeof Fact>;
export type FactInput = z.input<typeof Fact>;

/** 默认受众与 AI 用途（08 第 1.2 节） */
export const FACT_DEFAULTS = {
  confirmed: { audience: "public", aiUse: ["build", "match_rank", "match_cite"] },
  seeking: { audience: "event", aiUse: ["build", "match_rank", "match_cite"] },
  private: { audience: "owner", aiUse: ["build", "match_rank"] },
  sensitive: { audience: "owner", aiUse: ["build"] },
} as const satisfies Record<string, { audience: Audience; aiUse: readonly AiUse[] }>;
