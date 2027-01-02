import { authorized, eligible, needsVisible } from "./authorization";
import { directions, helpFor, sharedInterest } from "./proof";
import { memberCard } from "./member";
import { helpCard, interestCard } from "./reason";
import { matchesSnapshot, snapshot } from "./snapshot";
import type { EvidenceCard, PairDecision, PairInput, PairSnapshot } from "./types";

export type * from "./types";

function decision(
  status: "ineligible" | "unmatched" | EvidenceCard,
  priority: number,
): PairDecision {
  const result =
    typeof status === "string" ? { status, card: null } : { status: "matched", card: status };
  // 私密需要可能影响优先级，但不能让序列化结果透露是否有反向命中。
  return Object.defineProperty(result, "priority", {
    value: priority,
    enumerable: false,
  }) as PairDecision;
}

/** 每次只回答一个读者方向。反向请求必须从头获取对那位读者可见的资料。 */
export function judgePair(input: PairInput): PairDecision {
  if (!eligible(input)) return decision("ineligible", 0);
  const { viewer, candidate, intent, hints } = input;
  const them = authorized(candidate.profile!, hints?.factIds);
  if (!them.quotable.length) return decision("unmatched", 0);
  const mine = authorized(viewer.profile!, hints?.viewerFactIds);
  const requests = directions(viewer.needs, intent);
  const fallback = () => {
    const { card, related } = memberCard(them.quotable, requests);
    return decision(card, related ? 1 : 0);
  };
  if (!requests.length && (intent !== undefined || viewer.needs?.rank.length)) return fallback();
  const forward = helpFor(requests, them.quotable, them.usable);
  if (forward) {
    const other = directions(candidate.needs);
    const reverse = needsVisible(candidate.needs)
      ? helpFor(other, mine.quotable, mine.usable)
      : null;
    const rank = reverse || helpFor(other, mine.usable, mine.usable);
    return decision(helpCard(forward, reverse, input.surface), rank ? 3 : 2);
  }
  const interest = sharedInterest(requests, mine.quotable, them.quotable);
  if (!interest) return fallback();
  return decision(interestCard(interest.candidate, interest.viewer), 1);
}

/** 只在服务内保存快照，不把其中的版本、需要编号或其他排序信号发送给读者。 */
export function snapshotFor(input: PairInput): PairSnapshot | null {
  const { card } = judgePair(input);
  return card ? snapshot(input, card) : null;
}

/** 用最新权限、在场名单与本场有效需要重新判断，绝不复用旧理由。 */
export function recheckPair(input: PairInput, prior: PairSnapshot | null): EvidenceCard | null {
  if (!prior) return null;
  const { card } = judgePair(input);
  if (!card) return null;
  return matchesSnapshot(snapshot(input, card), prior) ? card : null;
}
