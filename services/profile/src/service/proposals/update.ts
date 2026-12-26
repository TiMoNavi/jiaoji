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
  const changed =
    JSON.stringify(data) !== JSON.stringify(before) || Boolean(op.text && op.text !== row.text);
  const promise = touchesOffer(row.blockType, before, data);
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
  { proposer, verbatim, materialOf }: Proposal,
  row: FactRow,
  op: SetFact,
  changed: boolean,
  promise: boolean,
) {
  const previous = metaOf(row);
  const humanApproved =
    previous.origin === "picked" || previous.origin === "user" || Boolean(previous.confirmedAt);
  let note: string | null = null;
  const hisWords = op.origin === "said" && !promise && (await verbatim(op.quote));
  if (changed && humanApproved && hisWords) {
    // 本人自己补充或纠正的：照他的话改，直接生效
    meta(row, { origin: "said", quote: op.quote?.slice(0, 200), by: proposer.actor });
    row.status = "confirmed";
  } else if (changed && humanApproved) {
    // 本人点选或确认过的内容被改写，又没有他的原话撑着：改完要他再看一眼
    meta(row, { origin: "inferred", by: proposer.actor, confirmedAt: undefined });
    row.status = "draft";
    note = "这条本人点选或确认过，改动后需要他再确认";
  } else if (op.origin || promise) {
    const fromMaterial = op.origin === "material" ? materialOf(op.src) : undefined;
    const exact =
      fromMaterial !== undefined
        ? Boolean(op.quote && quoteIsVerbatim(op.quote, [fromMaterial]))
        : op.origin === "said" && (await verbatim(op.quote));
    note = settle(runtime, row, op.origin ?? previous.origin, exact, promise);
    meta(row, {
      by: proposer.actor,
      ...(op.quote ? { quote: op.quote.slice(0, 200) } : {}),
    });
  } else {
    meta(row, { by: proposer.actor });
  }
  return note;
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
  changeText(row, op, data, notes);
  const note = await settleUpdate(runtime, proposal, row, op, changed, promise);
  if (op.origin === "material" && op.src) {
    row.sourceKind = op.src.kind;
    meta(row, { src: op.src });
  }
  touch(draft, row, now);
  if (row.blockType === "offers" && (op.value as { backedBy?: unknown } | undefined)?.backedBy)
    backed.push(row);
  applied.push({
    index,
    fact_id: row.id as never,
    needs_confirm: row.status !== "confirmed" || undefined,
    note: note ?? undefined,
  });
}
