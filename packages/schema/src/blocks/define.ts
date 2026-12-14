/**
 * 积木注册表接口与 x-role 标注。见 docs/design/06-blocks-and-templates.md 第 2 节。
 *
 * 一个积木 = 一类事实（item：每条事实的 data）+ 一组展示参数（props）+ 若干变体。
 * 积木的渲染、编辑器、guide.md 由 packages/blocks（任务 20）实现，并通过 `type` 与这里对应。
 */
import { z } from "zod";
import type { FactRole } from "../fact";

export const BLOCK_GROUPS = [
  "identity",
  "ability",
  "collab",
  "personal",
  "assessment",
  "social",
  "general",
] as const;
export type BlockGroup = (typeof BLOCK_GROUPS)[number];

/** ★ = P1，○ = P2，· = later */
export type BlockPriority = "P1" | "P2" | "later";

/**
 * 一个积木实例能挂多少条事实：
 * - none：不挂事实（例如 contact，渠道由联系方式服务按权限提供）
 * - one：最多一条（cover）
 * - many：任意条（experience、interests…）
 */
export type BlockCardinality = "none" | "one" | "many";

export interface XRoleMeta {
  "x-role": FactRole;
  /** "event"：该字段的内容只在活动范围内有意义（例如本场想找） */
  "x-scope"?: "event";
}

/** 给字段标注语义角色。匹配卡编译器只按角色取字段（06 第 2.1 节）。 */
export function role<T extends z.ZodType>(
  schema: T,
  r: FactRole,
  opts: { scope?: "event"; description?: string } = {},
): T {
  const meta: Record<string, unknown> = { "x-role": r };
  if (opts.scope) meta["x-scope"] = opts.scope;
  if (opts.description) meta.description = opts.description;
  return schema.meta(meta) as T;
}

/** 富文本行：纯字符串，或字符串与强调片段交错（来自 Amber 模板的 details 写法） */
export const RichLine = z
  .union([
    z.string().max(500),
    z.array(z.union([z.string().max(500), z.object({ emphasis: z.string().max(200) })])).max(20),
  ])
  .meta({ id: "RichLine", description: "一行文本；数组形式时 {emphasis} 片段会被强调显示" });
export type RichLine = z.infer<typeof RichLine>;

/** 把富文本行拍平成纯文本（用于 fact.text、匹配卡、搜索） */
export function richLineToText(line: RichLine): string {
  if (typeof line === "string") return line;
  return line.map((p) => (typeof p === "string" ? p : p.emphasis)).join("");
}

export interface BlockDefinition<
  Item extends z.ZodType | null = z.ZodType | null,
  Props extends z.ZodType = z.ZodType,
> {
  /** 积木类型，唯一。小写 snake_case */
  type: string;
  /** 中文名，用于编辑器和 Skill 文档 */
  label: string;
  group: BlockGroup;
  priority: BlockPriority;
  /** 该积木下事实的默认主角色（facts.role） */
  role: FactRole;
  cardinality: BlockCardinality;
  /** 每条事实的 data schema；cardinality 为 none 时为 null */
  item: Item;
  /** 积木实例的展示参数（不受权限裁剪，不得放联系方式和隐私内容） */
  props: Props;
  /** 允许的变体，第一个为默认值 */
  variants: readonly [string, ...string[]];
  /** 新事实默认只属于当前活动（例如 seeking） */
  eventScoped?: boolean;
  /**
   * 同一个积木实例最多挂几条事实。写入时由服务端校验（checkProfileIntegrity），
   * 不靠 Skill 里的“不要超过 N 个”：词块拼图每组最多 5 个词，多了就不是词块而是一堵墙。
   */
  maxFacts?: number;
  /** 给 AI 的一句话说明，汇总进 Skill 的 blocks.md；详细 guide 在 packages/blocks */
  summary: string;
}

export function defineBlock<Item extends z.ZodType | null, Props extends z.ZodType>(
  def: BlockDefinition<Item, Props>,
): BlockDefinition<Item, Props> {
  return def;
}

/* --------------------------------- 角色收集 --------------------------------- */

export interface FieldRole {
  /** 字段路径，例如 "resources"、"details[]"、"stats[].value" */
  path: string;
  role: FactRole;
  scope?: "event";
}

type JsonSchemaNode = {
  type?: string | string[];
  properties?: Record<string, JsonSchemaNode>;
  items?: JsonSchemaNode | JsonSchemaNode[];
  anyOf?: JsonSchemaNode[];
  oneOf?: JsonSchemaNode[];
  allOf?: JsonSchemaNode[];
  "x-role"?: FactRole;
  "x-scope"?: "event";
};

/** 从积木 item 的 JSON Schema 中收集 x-role 标注 */
export function collectFieldRoles(item: z.ZodType): FieldRole[] {
  const json = z.toJSONSchema(item, { io: "input", unrepresentable: "any" }) as JsonSchemaNode;
  const out = new Map<string, FieldRole>();
  const walk = (node: JsonSchemaNode | undefined, path: string) => {
    if (!node || typeof node !== "object") return;
    const r = node["x-role"];
    if (r && path) {
      const fr: FieldRole = { path, role: r };
      if (node["x-scope"]) fr.scope = node["x-scope"];
      out.set(path, fr);
    }
    for (const [k, child] of Object.entries(node.properties ?? {})) {
      walk(child, path ? `${path}.${k}` : k);
    }
    const items = node.items;
    if (Array.isArray(items)) items.forEach((c) => walk(c, `${path}[]`));
    else if (items) walk(items, `${path}[]`);
    for (const c of [...(node.anyOf ?? []), ...(node.oneOf ?? []), ...(node.allOf ?? [])]) {
      walk(c, path);
    }
  };
  walk(json, "");
  return [...out.values()];
}
