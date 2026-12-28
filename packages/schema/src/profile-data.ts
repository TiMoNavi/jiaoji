/**
 * 版式（积木树）与 profileData v2（对外交换的组装视图）。
 * 见 docs/design/06-blocks-and-templates.md 第 1、4 节；08 第 2.2 节。
 *
 * - 存储层：facts 表存事实，layouts 表存版式（只引用事实 ID）。
 * - profileData = 版式 + 版式引用到的事实 + 主人信息。按访问者裁剪后的视图也是 profileData：
 *   看不到的事实从 facts 中去掉，同时从 layout 的 factIds 中去掉（见 packages/policy 的 filterProfile）。
 */
import { z } from "zod";
import { getBlock } from "./blocks/registry";
import {
  ImageRef,
  IsoDateTime,
  LayoutScope,
  LensKind,
  TemplateId,
  ViewerKind,
  Uuid,
} from "./common";
import { Fact, SourceRef } from "./fact";
import { StorySummary } from "./people-drafts";
import { BlockId, FactId, Handle } from "./ids";

export const Theme = z
  .object({
    /** default = 首页视觉语言；doc = Amber 原版“飞书文档”风格（D6） */
    name: z.enum(["default", "doc"]).default("default"),
    /** 强调色，只允许 #rrggbb；青柠点缀和材质不可改 */
    accent: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .default("#5b3df5"),
    cover: z.enum(["grid", "gradient", "photo"]).default("grid"),
  })
  .meta({ id: "Theme" });
export type Theme = z.infer<typeof Theme>;

export const LayoutNode = z
  .object({
    id: BlockId,
    /** 积木类型，必须已在注册表中 */
    type: z.string().min(1).max(40),
    variant: z.string().max(30).optional(),
    /** 栏目标题（镜头可以改名，例如“我能负责的部分”） */
    title: z.string().max(40).optional(),
    subtitle: z.string().max(60).optional(),
    factIds: z.array(FactId).default([]),
    props: z.record(z.string(), z.unknown()).default({}),
    /** 本人在当前 scope 中隐藏了这个栏目 */
    hidden: z.boolean().default(false),
    /** 用户手动调整过：AI 之后不再改回去（06 第 4.1 节） */
    userLocked: z.boolean().default(false),
  })
  .meta({ id: "LayoutNode" });
export type LayoutNode = z.infer<typeof LayoutNode>;

export const Layout = z
  .object({
    template: TemplateId,
    theme: Theme.default({ name: "default", accent: "#5b3df5", cover: "grid" }),
    blocks: z.array(LayoutNode).max(60),
  })
  .meta({ id: "Layout" });
export type Layout = z.infer<typeof Layout>;

export const ProfileOwner = z
  .object({
    handle: Handle.optional(),
    displayName: z.string().min(1).max(40),
    avatar: ImageRef.optional(),
  })
  .meta({ id: "ProfileOwner" });

export const ProfileMeta = z
  .object({
    /** 草稿版本号（同步协议中的 draft_version） */
    draftVersion: z.int().nonnegative().optional(),
    /** 已发布的版本号（publications.pub_no） */
    publishedNo: z.int().positive().optional(),
    updatedAt: IsoDateTime.optional(),
    /** 这是哪种访问者看到的视图；缺省 = 本人视图（未裁剪） */
    view: ViewerKind.optional(),
  })
  .meta({ id: "ProfileMeta" });

/** 只有读出的主页可以隐去来源。写入事实、画布和 AI 提案仍须满足原始来源契约。 */
const ProfileFact = Fact.extend({
  /** 随该次发布冻结，不能由访谈工具直接写入事实。 */
  cardSummary: StorySummary.optional(),
  source: z.union([SourceRef, z.object({ kind: z.literal("withheld") })]),
}).meta({ id: "ProfileFact" });
export type ProfileFact = z.infer<typeof ProfileFact>;

const ProfileDataBase = z.object({
  schemaVersion: z.literal(2),
  owner: ProfileOwner,
  scope: LayoutScope.default("global"),
  lens: LensKind.optional(),
  layout: Layout,
  facts: z.array(ProfileFact).max(500),
  meta: ProfileMeta.default({}),
});

type IntegrityContext = {
  addIssue: (issue: { code: "custom"; message: string; path: PropertyKey[] }) => void;
};
type BlockDefinition = NonNullable<ReturnType<typeof getBlock>>;

function checkFact(fact: ProfileFact, index: number, ctx: IntegrityContext) {
  const def = getBlock(fact.block);
  if (!def) {
    ctx.addIssue({
      code: "custom",
      message: `未知的积木类型：${fact.block}`,
      path: ["facts", index, "block"],
    });
    return;
  }
  if (!def.item) {
    ctx.addIssue({
      code: "custom",
      message: `积木 ${fact.block} 不挂事实`,
      path: ["facts", index, "block"],
    });
    return;
  }
  const parsed = def.item.safeParse(fact.data);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      ctx.addIssue({
        code: "custom",
        message: `${fact.block}：${issue.message}`,
        path: ["facts", index, "data", ...issue.path],
      });
    }
  }
}

function checkBlockSettings(
  node: LayoutNode,
  def: BlockDefinition,
  path: PropertyKey[],
  ctx: IntegrityContext,
) {
  if (node.variant !== undefined && !def.variants.includes(node.variant)) {
    ctx.addIssue({
      code: "custom",
      message: `积木 ${node.type} 没有变体 ${node.variant}（可选：${def.variants.join("、")}）`,
      path: [...path, "variant"],
    });
  }
  const props = def.props.safeParse(node.props);
  if (!props.success) {
    for (const issue of props.error.issues) {
      ctx.addIssue({
        code: "custom",
        message: `${node.type}.props：${issue.message}`,
        path: [...path, "props", ...issue.path],
      });
    }
  }
}

function checkFactCount(
  node: LayoutNode,
  def: BlockDefinition,
  path: PropertyKey[],
  ctx: IntegrityContext,
) {
  if (def.cardinality === "none" && node.factIds.length > 0) {
    ctx.addIssue({
      code: "custom",
      message: `积木 ${node.type} 不挂事实`,
      path: [...path, "factIds"],
    });
  }
  if (def.maxFacts !== undefined && node.factIds.length > def.maxFacts) {
    ctx.addIssue({
      code: "custom",
      message: `积木 ${node.type} 最多挂 ${def.maxFacts} 条事实，现在是 ${node.factIds.length} 条`,
      path: [...path, "factIds"],
    });
  }
  if (def.cardinality === "one" && node.factIds.length > 1) {
    ctx.addIssue({
      code: "custom",
      message: `积木 ${node.type} 最多挂一条事实`,
      path: [...path, "factIds"],
    });
  }
}

function checkFactReferences(
  node: LayoutNode,
  facts: ReadonlyMap<string, ProfileFact>,
  path: PropertyKey[],
  ctx: IntegrityContext,
) {
  node.factIds.forEach((factId, index) => {
    const fact = facts.get(factId);
    if (!fact) {
      ctx.addIssue({
        code: "custom",
        message: `引用了不存在的事实：${factId}`,
        path: [...path, "factIds", index],
      });
    } else if (fact.block !== node.type) {
      ctx.addIssue({
        code: "custom",
        message: `事实 ${factId} 属于积木 ${fact.block}，不能放进 ${node.type}`,
        path: [...path, "factIds", index],
      });
    }
  });
}

/** 校验 profileData 的引用完整性和每条事实的积木 schema */
export function checkProfileIntegrity(
  value: z.infer<typeof ProfileDataBase>,
  ctx: IntegrityContext,
): void {
  const facts = new Map<string, ProfileFact>();
  value.facts.forEach((fact, index) => {
    if (facts.has(fact.id)) {
      ctx.addIssue({
        code: "custom",
        message: `事实 ID 重复：${fact.id}`,
        path: ["facts", index, "id"],
      });
    }
    facts.set(fact.id, fact);
    checkFact(fact, index, ctx);
  });

  const blockIds = new Set<string>();
  value.layout.blocks.forEach((node, index) => {
    const path = ["layout", "blocks", index];
    if (blockIds.has(node.id)) {
      ctx.addIssue({ code: "custom", message: `积木 ID 重复：${node.id}`, path: [...path, "id"] });
    }
    blockIds.add(node.id);
    const def = getBlock(node.type);
    if (!def) {
      ctx.addIssue({
        code: "custom",
        message: `未知的积木类型：${node.type}`,
        path: [...path, "type"],
      });
      return;
    }
    checkBlockSettings(node, def, path, ctx);
    checkFactCount(node, def, path, ctx);
    checkFactReferences(node, facts, path, ctx);
  });
}

/** 本人草稿只能保存带真实来源的事实。访客页专用的 withheld 不可回写。 */
export const DraftProfileData = ProfileDataBase.extend({
  facts: z.array(Fact).max(500),
}).superRefine(checkProfileIntegrity);
export type DraftProfileData = z.infer<typeof DraftProfileData>;

export const ProfileData = ProfileDataBase.superRefine(checkProfileIntegrity).meta({
  id: "ProfileData",
  description: "profileData v2：版式 + 版式引用的事实 + 主人信息。按访问者裁剪后的视图结构相同。",
});
export type ProfileData = z.infer<typeof ProfileData>;
export type ProfileDataInput = z.input<typeof ProfileData>;
/** 本人核对将要发布的内容或目前已发布的内容，不能冒充另一个账号。 */
export const ProfilePreviewQuery = z
  .strictObject({
    view: z.enum(["owner", "event", "anyone"]),
    version: z.enum(["draft", "published"]),
    event_id: Uuid.optional(),
  })
  .refine((query) => (query.view === "event") === (query.event_id !== undefined));
export type ProfilePreviewQuery = z.infer<typeof ProfilePreviewQuery>;

export * from "./profile-first-step";
