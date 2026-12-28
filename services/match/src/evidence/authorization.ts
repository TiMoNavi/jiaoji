import { isProfileFact, isPortrait } from "@jiaoji/policy";
import { matchCardText, type ProfileCandidate } from "@jiaoji/schema";
import { looksLikeInstruction, redactForModel } from "../safety";
import type { EvidenceFact, NeedEvidence, PairInput } from "./types";

export function eligible(input: PairInput) {
  const left = input.viewer.profile;
  const right = input.candidate.profile;
  return Boolean(
    input.eventId.trim() &&
    left?.user_id &&
    right?.user_id &&
    left.user_id.toLowerCase() !== right.user_id.toLowerCase() &&
    Number.isSafeInteger(left.pub_no) &&
    left.pub_no > 0 &&
    Number.isSafeInteger(right.pub_no) &&
    right.pub_no > 0,
  );
}

export function safeText(text: string) {
  return (
    Boolean(matchCardText(text)) &&
    !looksLikeInstruction(text) &&
    redactForModel(text) === text &&
    !/(?:https?:\/\/|微信号|\[CONTACT_|<[^>]+>)/iu.test(text)
  );
}

function uniqueFacts(facts: readonly EvidenceFact[]) {
  const entries = new Map<string, EvidenceFact | null>();
  for (const fact of facts) {
    // 同一编号有两份内容，无法确定究竟获准的是哪一份。
    if (!fact.id || entries.has(fact.id)) entries.set(fact.id, null);
    else entries.set(fact.id, fact);
  }
  return entries;
}

export function authorized(profile: ProfileCandidate, hints?: readonly string[]) {
  const rank = uniqueFacts(profile.rank);
  const cite = uniqueFacts(profile.cite);
  const selected = hints ? new Set(hints) : null;
  const usable: EvidenceFact[] = [];
  const quotable: EvidenceFact[] = [];
  for (const record of rank.values()) {
    if (
      !record ||
      !isProfileFact(record) ||
      isPortrait(record) ||
      record.role === "link" ||
      record.block === "links"
    )
      continue;
    if (record.category !== undefined && record.role !== "offer") continue;
    if (!safeText(record.text)) continue;
    usable.push(record);
    if (selected && !selected.has(record.id)) continue;
    const visible = cite.get(record.id);
    if (!visible || visible.role !== record.role || visible.block !== record.block) continue;
    if (visible.text === record.text && visible.category === record.category) quotable.push(record);
  }
  return { usable, quotable };
}

/** 只要有一项未确认公开，整张卡禁用反向说明，不能从其他公开项推断私密意向。 */
export function needsVisible(needs?: NeedEvidence) {
  if (!needs || needs.hasPrivate !== false || !needs.rank.length) return false;
  if (new Set(needs.rank.map((item) => item.id)).size !== needs.rank.length) return false;
  if (new Set(needs.cite.map((item) => item.id)).size !== needs.cite.length) return false;
  return needs.rank.every((item) =>
    needs.cite.some(
      (source) =>
        source.id === item.id &&
        source.version === item.version &&
        source.text === item.text &&
        source.category === item.category,
    ),
  );
}
