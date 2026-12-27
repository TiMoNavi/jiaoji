import { checkBlockText, requireProfileBlock } from "../editor-policy";
import type { OperationOf, Proposal } from "./session";
import { getBlock } from "@jiaoji/schema";
import { OpError } from "../types";
import { newNode } from "../layout";
import { issuesText } from "../validation";

export function addBlock(proposal: Proposal, op: OperationOf<"add_block">, index: number) {
  const { draft, lens, refs, applied } = proposal;
  requireProfileBlock(op.type);
  checkBlockText(op.title);
  const definition = getBlock(op.type);
  if (!definition) throw new OpError("validation_failed", `没有积木 ${op.type}`);
  if (op.variant && !definition.variants.includes(op.variant))
    throw new OpError(
      "validation_failed",
      `积木 ${op.type} 没有变体 ${op.variant}（可选：${definition.variants.join("、")}）`,
    );
  const node = newNode(draft, lens, op.type, {
    variant: op.variant,
    title: op.title ?? lens.blocks[op.type]?.title,
  });
  if (op.after) {
    const at = draft.nodes.findIndex((n) => n.id === op.after);
    if (at >= 0) {
      draft.nodes.splice(draft.nodes.indexOf(node), 1);
      draft.nodes.splice(at + 1, 0, node);
    }
  }
  if (op.ref) refs.set(op.ref, node.id);
  applied.push({ index, block_id: node.id as never, ref: op.ref });
}

export function updateBlock(proposal: Proposal, op: OperationOf<"set_block">, index: number) {
  const { draft, resolve, proposer, applied } = proposal;
  const node = draft.nodes.find((n) => n.id === resolve(op.block_id));
  if (!node) throw new OpError("not_found", `找不到积木 ${op.block_id}`);
  if (proposer.actor === "ai" && node.userLocked)
    throw new OpError("user_locked", `本人手动调整过积木 ${node.id}，不要再改`);
  checkBlockText({ title: op.title, props: op.props });
  const definition = getBlock(node.type)!;
  if (op.variant) {
    if (!definition.variants.includes(op.variant))
      throw new OpError(
        "validation_failed",
        `积木 ${node.type} 没有变体 ${op.variant}（可选：${definition.variants.join("、")}）`,
      );
    node.variant = op.variant;
  }
  if (op.title !== undefined) node.title = op.title;
  if (op.props) {
    const parsed = definition.props.safeParse({ ...node.props, ...op.props });
    if (!parsed.success)
      throw new OpError("validation_failed", `${node.type}.props：${issuesText(parsed.error)}`);
    node.props = parsed.data as Record<string, unknown>;
  }
  if (op.hidden !== undefined) node.hidden = op.hidden;
  draft.layoutChanged = true;
  applied.push({ index, block_id: node.id as never });
}

export function moveBlock(proposal: Proposal, op: OperationOf<"move_block">, index: number) {
  const { draft, resolve, proposer, applied } = proposal;
  const at = draft.nodes.findIndex((n) => n.id === resolve(op.block_id));
  if (at < 0) throw new OpError("not_found", `找不到积木 ${op.block_id}`);
  const [node] = draft.nodes.splice(at, 1);
  if (proposer.actor === "ai" && node!.userLocked) {
    draft.nodes.splice(at, 0, node!);
    throw new OpError("user_locked", `本人手动调整过积木 ${node!.id}，不要再改`);
  }
  draft.nodes.splice(Math.min(op.index, draft.nodes.length), 0, node!);
  draft.layoutChanged = true;
  applied.push({ index, block_id: node!.id as never });
}

export function removeBlock(proposal: Proposal, op: OperationOf<"remove_block">, index: number) {
  const { draft, resolve, applied } = proposal;
  const at = draft.nodes.findIndex((n) => n.id === resolve(op.block_id));
  if (at < 0) throw new OpError("not_found", `找不到积木 ${op.block_id}`);
  const node = draft.nodes[at]!;
  if (node.factIds.length)
    throw new OpError(
      "conflict",
      `积木 ${node.id} 里还有 ${node.factIds.length} 条事实，先用 remove 删掉它们`,
    );
  draft.nodes.splice(at, 1);
  draft.layoutChanged = true;
  applied.push({ index, block_id: node.id as never });
}
