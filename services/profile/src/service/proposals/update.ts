import { isDeepStrictEqual } from "node:util";
import { proposalSource } from "./source";
import { checkTextEdit } from "../editor-policy";
import type { OperationOf, Proposal } from "./session";
import { containsContact, metaOf, quoteIsVerbatim, touchesOffer, type FactRow } from "../../model";
import { setAtPointer } from "../validation";
import { OpError } from "../types";
import { meta, settle, touch, validateItem } from "../facts";
import { NOTE_LIKE, autoText } from "../labels";
import type { ProfileRuntime } from "../runtime";

type SetFact = OperationOf<"set">;

function updatedItem(op: SetFact, row: FactRow) {
  checkTextEdit(op.value, op.path);
  if (op.src?.kind === "photo") throw new OpError("validation_failed", "照片请选择后再保存");
  const before = (row.data ?? {}) as Record<string, unknown>;
  let next: Record<string, unknown>;
  if (op.path) next = setAtPointer(before, op.path, op.value);
  else if (op.value && typeof op.value === "object" && !Array.isArray(op.value))
    next = { ...before, ...(op.value as Record<string, unknown>) };
  else
    throw new OpError("validation_failed", "value 应为对象（只放要改的字段）；改某个字段用 path");
  const { data } = validateItem(row.blockType, next, op.text);
  if (containsContact(op.quote)) throw new OpError("validation_failed", "quote 里像是有联系方式");
  const changedText = Boolean(op.text && op.text !== row.text);
  const changed = changedText || !isDeepStrictEqual(data, before);
  const promise =
    touchesOffer(row.blockType, before, data) ||
    (changedText && touchesOffer(row.blockType, undefined, data));
  return { data, changed, promise };
}

function changeText(row: FactRow, op: SetFact, data: Record<string, unknown>, notes: string[]) {
  row.data = data;
  if (op.text) {
    if (NOTE_LIKE.test(op.text) || op.text.trim().length < 4) {
      row.text = autoText(row.blockType, data as Record<string, unknown>);
      notes.push("text 要写这条事实本身，不是“补充…”这样的修改说明，已按内容自动生成");
    } else row.text = op.text.slice(0, 500);
  }
}

async function settleUpdate(
  runtime: ProfileRuntime,
  proposal: Proposal,
  row: FactRow,
  op: SetFact,
  promise: boolean,
) {
  const previous = metaOf(row);
  const approved =
    previous.origin === "picked" || previous.origin === "user" || Boolean(previous.confirmedAt);
  const origin = op.origin ?? "inferred";
  const exact =
    origin === "material"
      ? Boolean(op.quote && quoteIsVerbatim(op.quote, [proposal.materialOf(op.src)]))
      : origin === "said" && (await proposal.verbatim(op.quote));
  const src = proposalSource(proposal, op);
  row.sourceKind = src.kind;
  meta(row, { src, by: proposal.proposer.actor, quote: op.quote, confirmedAt: undefined });
  if (approved && origin === "material" && exact && !promise) {
    meta(row, { origin });
    row.status = "draft";
    return "这条本人确认过，按资料改动后需要他再确认";
  }
  return settle(runtime, row, origin, exact, promise);
}

export async function updateFact(
  runtime: ProfileRuntime,
  proposal: Proposal,
  op: SetFact,
  index: number,
) {
  const { rowOf, lockedByUser, notes, draft, now, backed, applied } = proposal;
  const row = rowOf(op.fact);
  lockedByUser(row);
  const { data, changed, promise } = updatedItem(op, row);
  let note: string | null = null;
  if (changed) {
    note = await settleUpdate(runtime, proposal, row, op, promise);
    changeText(row, op, data, notes);
    touch(draft, row, now);
    if (row.blockType === "offers" && (op.value as { backedBy?: unknown } | undefined)?.backedBy)
      backed.push(row);
  }
  applied.push({
    index,
    fact_id: row.id as never,
    needs_confirm: row.status !== "confirmed" || undefined,
    note: note ?? undefined,
  });
}
