import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { authorized } from "./authorization";
import type { EvidenceCard, EvidenceSide, PairInput, PairSnapshot } from "./types";

function memberRevision(side: EvidenceSide) {
  const { user_id, pub_no } = side.profile!;
  const revision = side.profile!.consent_revision;
  const needs = (side.needs?.rank ?? [])
    .map(({ id, version }) => ({ id, version }))
    .sort((left, right) => left.id.localeCompare(right.id));
  return { user_id, pub_no, needs, ...(revision ? { consent_revision: revision } : {}) };
}

// 对话中还可能引用过卡片理由之外的事实，权限收窄后不能复用那段对话。
function citations(side: EvidenceSide) {
  return authorized(side.profile!)
    .quotable.map(({ id, role, block, text, category }) => [
      id,
      role,
      block,
      text,
      category ?? null,
    ])
    .sort(([a], [b]) => a!.localeCompare(b!));
}

/** 记录参与本轮判断的需要版本，不保留原句。即使同一事实能支持多个问题，也不混用结果。 */
export function snapshot(input: PairInput, card: EvidenceCard): PairSnapshot {
  const signature = [
    input.intent ?? null,
    card.kind,
    card.fact_ids,
    card.viewer_fact_ids,
    card.reason,
    citations(input.viewer),
    citations(input.candidate),
  ];
  return {
    eventId: input.eventId,
    viewer: memberRevision(input.viewer),
    candidate: memberRevision(input.candidate),
    revision: createHash("sha256").update(JSON.stringify(signature)).digest("hex"),
  };
}

export function matchesSnapshot(current: PairSnapshot, previous: PairSnapshot) {
  return isDeepStrictEqual(current, previous);
}
