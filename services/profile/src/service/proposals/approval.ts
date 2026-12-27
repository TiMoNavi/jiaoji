import type { FactRow } from "../../model";
import { OpError, type Card } from "../types";
import type { Proposal } from "./session";
import { cardsFor } from "../cards";

// 口头答复只能对应同一对话里紧接着的那张卡。旧卡、同轮多张卡或缺少核对信息时，仍可由本人点选。
async function replyFor({ session, draft, proposer, spoken, userRepliedAfter }: Proposal) {
  if (!spoken?.length || !proposer.conversationId) return;
  const choices = cardsFor(session, draft).filter(
    (c) => c.review?.conversationId === proposer.conversationId,
  );
  const card = choices.at(-1);
  const review = card?.review;
  if (!card || !review || review.previousMessages + 1 !== spoken.length) return;
  if (choices.at(-2)?.review?.previousMessages === review.previousMessages) return;
  if (!(await userRepliedAfter(card.at))) return;
  const text = spoken[0]!
    .normalize("NFKC")
    .trim()
    .replace(/[!。.]+$/u, "")
    .trim();
  return { card, review, text };
}

function explicitlyAgreed(text: string, amount: number) {
  const normalized = text.replace(/[\s,，、]+/gu, "");
  if (/^(?:全都|都|全部)(?:对|对的|没错|正确|确认|无误|同意)$/u.test(normalized)) return true;
  return (
    amount === 1 &&
    /^(?:对|对的|是|是的|准确|确认|确认无误|没错|没问题|就是这样|对就是这样|是的没错|正确|同意|yes)$/iu.test(
      normalized,
    )
  );
}

export async function requireApproval(proposal: Proposal, row: FactRow) {
  if (proposal.proposer.actor !== "ai") return;
  if (row.status === "confirmed") proposal.lockedByUser(row);
  const reply = await replyFor(proposal);
  const versions = reply?.review.revisions;
  if (
    !reply ||
    reply.card.type !== "confirm" ||
    !versions ||
    versions[row.id] !== row.rev ||
    !explicitlyAgreed(reply.text, Object.keys(versions).length)
  ) {
    throw new OpError("forbidden", "尚未明确确认此版本，请本人在确认卡上点选，或重新发卡核对。");
  }
}

export async function requireChoice(proposal: Proposal, card: Card, choices: string[]) {
  if (proposal.proposer.actor !== "ai") return;
  const reply = await replyFor(proposal);
  const labels = choices.map((label) => label.normalize("NFKC").trim());
  const answer = reply?.text.replace(/^我选(?:择)?\s*/u, "");
  if (
    reply?.card.id !== card.id ||
    !answer ||
    ![labels.join("、"), labels.join(",")].includes(answer)
  ) {
    throw new OpError("forbidden", "尚未收到与卡片一致的选择，请本人在选项卡上点选。");
  }
}
