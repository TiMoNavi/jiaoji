import { requireApproval, requireChoice } from "./approval";
import { checkTextEdit } from "../editor-policy";
import type { OperationOf, Proposal } from "./session";
import { unplace } from "../layout";
import { meta, touch } from "../facts";
import { OpError } from "../types";
import { cardsFor } from "../cards";
import { pickInto } from "../choices";

export function removeFact(proposal: Proposal, op: OperationOf<"remove">, index: number) {
  const { rowOf, lockedByUser, draft, now, applied } = proposal;
  const row = rowOf(op.fact);
  lockedByUser(row);
  checkTextEdit(row.data);
  row.status = "withdrawn";
  unplace(draft, row.id);
  touch(draft, row, now);
  draft.rows.delete(row.id);
  applied.push({ index, fact_id: row.id as never });
}

export async function confirmFact(proposal: Proposal, op: OperationOf<"confirm">, index: number) {
  const { rowOf, draft, now, applied } = proposal;
  const row = rowOf(op.fact);
  await requireApproval(proposal, row);
  row.status = "confirmed";
  // 确认不改变撰写者，尤其不能解开本人快填内容的保护。
  meta(row, { confirmedAt: now.toISOString() });
  touch(draft, row, now);
  applied.push({ index, fact_id: row.id as never });
}

export async function acceptChoice(proposal: Proposal, op: OperationOf<"pick">, index: number) {
  const {
    session,
    proposer,
    userId,
    draft,
    lens,
    eventId,
    now,
    refs,
    applied,
    notes,
    backed,
    advance,
  } = proposal;
  const card = cardsFor(session, draft).find((c) => c.id === op.card && c.type === "ask");
  if (!card) throw new OpError("not_found", `找不到选项卡 ${op.card}`);
  await requireChoice(proposal, card, op.choices);
  const picked = pickInto(
    userId,
    session,
    draft,
    lens,
    eventId,
    card,
    op.choices,
    proposer,
    now,
    refs,
  );
  for (const p of picked.applied) applied.push({ index, ...p });
  notes.push(...picked.notes);
  for (const row of picked.rows) {
    if (row.blockType === "offers") backed.push(row);
    await advance(row.blockType, "picked");
  }
}
