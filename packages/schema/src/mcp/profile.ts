/**
 * profile.* 工具（02 第 5 节；21 实现）。
 */
import { z } from "zod";
import { AiUse, Audience, LensKind } from "../common";
import { FirstStepGuidance } from "../profile-first-step";
import { FactStatus, SourceRef } from "../fact";
import { BuilderPhase, ChecklistState } from "../flow";
import { BlockId, FactId, TempId } from "../ids";
import { EventContext, LensConfig } from "../lens";
import { defineTool } from "./define";

/* ---------------------------------- propose ---------------------------------- */

const FactRef = z.union([FactId, TempId]);

/** JSON Pointer（RFC 6901），指向事实 data 内部，例如 "/details/0" */
const DataPath = z.string().regex(/^(\/[^/]*)*$/, "JSON Pointer，例如 /details/0");

export const ProposeOp = z
  .discriminatedUnion("op", [
    z.object({
      op: z.literal("add"),
      /** 积木类型；value 按该积木的 item schema 校验 */
      block: z.string(),
      value: z.record(z.string(), z.unknown()),
      /** 一句话可读文本（≤500 字），用于上下文、匹配卡和搜索 */
      text: z.string().min(1).max(500),
      /**
       * said = 本人在对话里说的；material = 资料里写着的；inferred = AI 推断或概括的。
       * inferred 的事实在本人确认前不上页面、不计入清单；said 的 quote 由服务端对照对话核对，对不上按 inferred 处理。
       */
      origin: z.enum(["said", "material", "inferred"]),
      /** 本人原话或资料原文，≤200 字 */
      quote: z.string().max(200).optional(),
      /** 出处。省略时 said/inferred 记为本轮访谈；material 要带上（文件或链接） */
      src: SourceRef.optional(),
      /** event = 只属于当前活动（本场需要由推荐服务单独保存） */
      scope: z.enum(["global", "event"]).optional(),
      /** AI 只能收紧受众（例如敏感信息设为 owner），不能放宽；放宽只能由人操作 */
      audience: Audience.optional().describe(
        "一般不要填，服务端有默认的可见范围。只有本人明确说“这条只给某些人看”时才收紧，并带上他的原话 quote；没有原话会被忽略",
      ),
      ai_use: z.array(AiUse).optional(),
      /** 同一次调用中后续操作引用这条新事实用的临时 ID */
      ref: TempId.optional(),
      /** 放进哪个积木实例；省略时放进同类型的第一个积木，没有就新建 */
      place: z
        .object({
          block_id: z.union([BlockId, TempId]).optional(),
          index: z.int().nonnegative().optional(),
        })
        .optional(),
    }),
    z.object({
      op: z.literal("set"),
      fact: FactRef,
      /** 省略 = 用 value 整体替换 data；否则替换 path 指向的字段 */
      path: DataPath.optional(),
      value: z.unknown(),
      text: z.string().min(1).max(500).optional(),
      origin: z.enum(["said", "material", "inferred"]).optional(),
      quote: z.string().max(200).optional(),
      src: SourceRef.optional(),
    }),
    z.object({
      op: z.literal("remove"),
      fact: FactId,
      src: SourceRef.optional(),
      reason: z.string().max(200).optional(),
    }),
    /** 把本人在 ui.ask 卡片上点中的选项原样写入（origin 记为 picked，直接生效） */
    z.object({
      op: z.literal("pick"),
      card: z.string().max(60),
      choices: z.array(z.string().max(40)).min(1).max(8),
    }),
    /** 本人在对话里明确说“对”之后标成已确认；界面上点“对”时由服务端直接完成，模型一般不需要调用 */
    z.object({ op: z.literal("confirm"), fact: FactRef }),
    z.object({
      op: z.literal("add_block"),
      type: z.string(),
      variant: z.string().optional(),
      title: z.string().max(40).optional(),
      /** 插在哪个积木之后；省略 = 按镜头默认顺序 */
      after: BlockId.optional(),
      ref: TempId.optional(),
    }),
    z.object({
      op: z.literal("set_block"),
      block_id: BlockId,
      variant: z.string().optional(),
      title: z.string().max(40).optional(),
      props: z.record(z.string(), z.unknown()).optional(),
      hidden: z.boolean().optional(),
    }),
    z.object({ op: z.literal("move_block"), block_id: BlockId, index: z.int().nonnegative() }),
    z.object({ op: z.literal("remove_block"), block_id: BlockId }),
  ])
  .meta({ id: "ProposeOp" });
export type ProposeOp = z.infer<typeof ProposeOp>;

export const ProposeInput = z
  .object({
    ops: z.array(ProposeOp).min(1).max(30),
    /** 模型读到的草稿版本；落后时服务端自动合并不重叠的修改，重叠处以用户为准 */
    base_version: z.int().nonnegative().optional(),
  })
  .meta({ id: "ProposeInput" });
export type ProposeInput = z.infer<typeof ProposeInput>;

export const ProposeResult = z
  .object({
    draft_version: z.int().nonnegative(),
    applied: z.array(
      z.object({
        index: z.int().nonnegative(),
        fact_id: FactId.optional(),
        block_id: BlockId.optional(),
        ref: TempId.optional(),
        /** 写进去了，但要本人确认后才上页面 */
        needs_confirm: z.boolean().optional(),
        /** pick 时，对应的选项 */
        choice: z.string().optional(),
        note: z.string().optional(),
      }),
    ),
    rejected: z.array(
      z.object({
        index: z.int().nonnegative(),
        code: z.enum(["validation_failed", "not_found", "user_locked", "forbidden", "conflict"]),
        message: z.string(),
      }),
    ),
    /** 例如“用户刚手动修改了 X，请以新内容为准” */
    notes: z.array(z.string()).default([]),
    /** 这次动过的事实里内容太薄的（只有标题，缺描述、时间、做了什么）：接着问、补完 */
    thin: z.array(z.string()).default([]),
    checklist: ChecklistState.optional(),
  })
  .meta({ id: "ProposeResult" });
export type ProposeResult = z.infer<typeof ProposeResult>;

/* ---------------------------------- get_draft --------------------------------- */

export const DraftFactDigest = z.object({
  id: FactId,
  text: z.string(),
  status: FactStatus,
  audience: Audience,
  event_scoped: z.boolean(),
  /** 上次 AI 写入之后，用户在画布上改过 */
  user_edited: z.boolean(),
  rev: z.int().positive(),
});

export const DraftDigest = z
  .object({
    draft_version: z.int().nonnegative(),
    template: z.string(),
    blocks: z.array(
      z.object({
        id: BlockId,
        type: z.string(),
        title: z.string().optional(),
        hidden: z.boolean(),
        user_locked: z.boolean(),
        facts: z.array(DraftFactDigest),
      }),
    ),
    /** 还没放进任何积木的事实 */
    unplaced: z.array(DraftFactDigest).default([]),
    /** 自上一轮以来用户的手动修改摘要 */
    user_changes: z.array(z.string()).default([]),
  })
  .meta({ id: "DraftDigest", description: "草稿的压缩视图（给模型看）" });
export type DraftDigest = z.infer<typeof DraftDigest>;

/* ----------------------------------- 工具表 ----------------------------------- */

export const profileGetContext = defineTool({
  name: "profile.get_context",
  namespace: "profile",
  status: "stable",
  sideEffect: "none",
  description:
    "读取活动信息、镜头配置、当前阶段、清单进度、是否老用户、这一页现在够不够发（readiness），以及本人交过的资料（materials：状态和开头一段正文）。对方说刚传了东西，就再调一次。",
  input: z.object({}),
  output: z.object({
    event: EventContext.nullable(),
    lens_kind: LensKind,
    lens: LensConfig,
    phase: BuilderPhase,
    checklist: ChecklistState,
    returning_user: z.boolean(),
    first_step: FirstStepGuidance.optional(),
    /** 这一页现在够不够发（只看已确认的内容）：thin 很少 / fair 能看 / good 够用 */
    readiness: z
      .object({
        level: z.enum(["thin", "fair", "good"]),
        missing: z.array(z.string()),
        thin: z.array(z.string()),
        message: z.string(),
      })
      .optional(),
    /** 本人交过的资料：状态和开头一段正文（联系方式已是占位符）。读完整份用 material.read */
    materials: z
      .array(
        z.object({
          id: z.string(),
          kind: z.string(),
          title: z.string().optional(),
          url: z.string().optional(),
          status: z.string(),
          chunks: z.number(),
          excerpt: z.string().optional(),
        }),
      )
      .default([]),
  }),
});

export const profileGetDraft = defineTool({
  name: "profile.get_draft",
  namespace: "profile",
  status: "stable",
  sideEffect: "none",
  description:
    "读取当前草稿的压缩视图；用户在画布上的手动修改会标出来。sections 可按积木类型或积木 ID 过滤。",
  input: z.object({ sections: z.array(z.string()).max(30).optional() }),
  output: DraftDigest,
});

export const profilePropose = defineTool({
  name: "profile.propose",
  namespace: "profile",
  status: "stable",
  sideEffect: "draft",
  description:
    "增、改、删事实或积木。每得到一条信息就调用，并标明来源。服务端按积木 schema 校验后写入草稿并返回差异。",
  input: ProposeInput,
  output: ProposeResult,
});

export const profilePolish = defineTool({
  name: "profile.polish",
  namespace: "profile",
  status: "stable",
  sideEffect: "ui",
  description: "为指定字段提供 2–3 个润色备选，放到画布中由用户挑选；不直接改草稿。",
  input: z.object({
    targets: z
      .array(
        z.object({
          fact: FactId,
          path: DataPath.optional(),
          options: z.array(z.string().min(1).max(500)).min(2).max(3),
        }),
      )
      .min(1)
      .max(5),
  }),
  output: z.object({ pending: z.int().nonnegative() }),
});

export const profileSetStrengths = defineTool({
  name: "profile.set_strengths",
  namespace: "profile",
  status: "placeholder",
  sideEffect: "draft",
  description: "（占位，21 与 25 细化）写入优势 Top 5 及本人的理解。",
  input: z.object({
    source: z.enum(["card_sort", "ipip", "gallup_self_report"]),
    items: z
      .array(z.object({ name: z.string().max(40), understanding: z.string().max(300).optional() }))
      .min(1)
      .max(5),
  }),
  output: z.object({ draft_version: z.int().nonnegative() }),
});

export const profileRequestReview = defineTool({
  name: "profile.request_review",
  namespace: "profile",
  status: "placeholder",
  sideEffect: "ui",
  description: "（占位，21 细化）请用户在画布上逐条确认指定事实。",
  input: z.object({
    facts: z.array(FactId).max(50).optional(),
    message: z.string().max(200).optional(),
  }),
  output: z.object({ pending: z.int().nonnegative() }),
});

export const PROFILE_TOOLS = [
  profileGetContext,
  profileGetDraft,
  profilePropose,
  profilePolish,
  profileSetStrengths,
  profileRequestReview,
] as const;
