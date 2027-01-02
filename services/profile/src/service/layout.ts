import { OpError, type Draft } from "./types";
import { getBlock, newBlockId, type LayoutNode, type LensConfig } from "@jiaoji/schema";
import { orderIndex, type FactRow } from "../model";

/** 一个积木类型在版式里的位置：按镜头给的顺序插入 */
export function newNode(
  draft: Draft,
  lens: LensConfig,
  type: string,
  extra: Partial<LayoutNode> = {},
): LayoutNode {
  const definition = getBlock(type)!;
  const node: LayoutNode = {
    id: newBlockId(),
    type,
    title: lens.blocks[type]?.title,
    factIds: [],
    props: {},
    hidden: false,
    userLocked: false,
    ...extra,
  };
  if (definition.variants.length && !node.variant && extra.variant) node.variant = extra.variant;
  const at = draft.nodes.findIndex((n) => orderIndex(lens, n.type) > orderIndex(lens, type));
  if (at < 0) draft.nodes.push(node);
  else draft.nodes.splice(at, 0, node);
  draft.layoutChanged = true;
  return node;
}

function nodeFor(
  draft: Draft,
  lens: LensConfig,
  block: string,
  place?: { block_id?: string; index?: number },
  refs?: Map<string, string>,
) {
  const wanted = place?.block_id ? (refs?.get(place.block_id) ?? place.block_id) : undefined;
  let node = wanted
    ? draft.nodes.find((n) => n.id === wanted)
    : draft.nodes.find((n) => n.type === block);
  if (wanted && !node) throw new OpError("not_found", `找不到积木 ${wanted}`);
  if (node && node.type !== block)
    throw new OpError(
      "validation_failed",
      `积木 ${node.id} 是 ${node.type}，放不了 ${block} 的事实`,
    );
  node ??= newNode(draft, lens, block);
  return node;
}

export function place(
  draft: Draft,
  lens: LensConfig,
  row: FactRow,
  where?: { block_id?: string; index?: number },
  refs?: Map<string, string>,
) {
  const definition = getBlock(row.blockType)!;
  const node = nodeFor(draft, lens, row.blockType, where, refs);
  if (definition.cardinality === "one" && node.factIds.length >= 1) {
    throw new OpError(
      "validation_failed",
      `${definition.label}只能有一条，已经有了（${node.factIds[0]}），请用 set 修改它`,
    );
  }
  if (definition.maxFacts !== undefined && node.factIds.length >= definition.maxFacts) {
    throw new OpError(
      "validation_failed",
      `${definition.label}最多 ${definition.maxFacts} 条，已经满了`,
    );
  }
  const index = where?.index ?? node.factIds.length;
  node.factIds.splice(Math.min(index, node.factIds.length), 0, row.id);
  draft.layoutChanged = true;
}

export function unplace(draft: Draft, id: string) {
  for (const node of draft.nodes) {
    const i = node.factIds.indexOf(id);
    if (i >= 0) {
      node.factIds.splice(i, 1);
      draft.layoutChanged = true;
    }
  }
}

/** 第一次进来时给一份空草稿：只有“联系我”的入口，其余积木随事实出现 */
export function seedLayout(draft: Draft, lens: LensConfig) {
  if (draft.nodes.length === 0) {
    draft.template =
      lens.default_layout === "manual" || lens.default_layout === "card"
        ? lens.default_layout
        : "manual";
    newNode(draft, lens, "contact");
  }
}

export const THEME = { name: "default", accent: "#6830db", cover: "grid" } as const;
