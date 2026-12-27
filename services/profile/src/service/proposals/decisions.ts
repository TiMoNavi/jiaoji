import { checkTextEdit } from "../editor-policy";
import type { OperationOf, Proposal } from "./session";
import { unplace } from "../layout";
import { meta, touch } from "../facts";
import { OpError, type Card } from "../types";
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
  const { rowOf, session, proposer, userRepliedAfter, draft, now, applied } = proposal;
  const row = rowOf(op.fact);
  // 确认必须来自本人：这条先出现在确认卡上，之后他回过话。界面上点“对”由 confirm() 直接完成，不走这里
  const cards = ((session.cards as Card[]) ?? []).filter(
    (c) => c.type === "confirm" && (c.facts as string[]).includes(row.id),
  );
  let shown = false;
  for (const card of cards) if (await userRepliedAfter(card.at)) shown = true;
  if (proposer.actor === "ai" && !shown) {
    throw new OpError(
      "forbidden",
      "这条还没经本人确认：先用 ui.confirm_facts 发确认卡，等他回复说对了再 confirm",
    );
  }
  row.status = "confirmed";
  meta(row, { confirmedAt: now.toISOString(), by: proposer.actor });
  touch(draft, row, now);
  applied.push({ index, fact_id: row.id as never });
}

export async function acceptChoice(proposal: Proposal, op: OperationOf<"pick">, index: number) {
  const {
    session,
    proposer,
    userRepliedAfter,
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
  const card = ((session.cards as Card[]) ?? []).find((c) => c.id === op.card && c.type === "ask");
  if (!card) throw new OpError("not_found", `找不到选项卡 ${op.card}`);
  if (proposer.actor === "ai" && !(await userRepliedAfter(card.at))) {
    throw new OpError("forbidden", "还没收到他的选择：卡片发出去以后他没有回过话");
  }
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
