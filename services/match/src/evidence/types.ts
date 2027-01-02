import type { MemberNeed, ProfileCandidate, ResourceKind } from "@jiaoji/schema";

export type NeedSignal = MemberNeed;
export interface NeedEvidence {
  rank: readonly NeedSignal[];
  cite: readonly NeedSignal[];
  hasPrivate: boolean;
  readonly memberTexts?: readonly string[];
}

/** 上游按本场及读者实时查授权。未入场、未发布、候选撤回授权均用 null。
 * 读者关闭被推荐仍可主动找人，传本人发布版，未授权的事实集合为空。
 */
export interface EvidenceSide {
  profile: ProfileCandidate | null;
  needs?: NeedEvidence;
}

export interface PairInput {
  eventId: string;
  surface?: "discover" | "dialogue" | "team";
  viewer: EvidenceSide;
  candidate: EvidenceSide;
  /** 提问或队伍明确给出的方向，优先于平时填写的需要。 */
  intent?: string;
  /** 只接受候选引用编号，模型的措辞、结论和分数不是证据。 */
  hints?: { factIds: readonly string[]; viewerFactIds?: readonly string[] };
}

/** 历史供给可能没有分类。分类仅用于排除冲突，不能单独作为证据。 */
export type EvidenceFact = ProfileCandidate["rank"][number] & { category?: ResourceKind };

export interface EvidenceCard {
  kind: "mutual" | "help" | "interest" | "member";
  reason: string;
  fact_ids: string[];
  viewer_fact_ids: string[];
}

/** priority 仅在服务内排序使用，不可作为对外字段。 */
export type PairDecision =
  | { status: "ineligible" | "unmatched"; card: null; readonly priority: 0 }
  | { status: "matched"; card: EvidenceCard; readonly priority: number };

export interface PairSnapshot {
  eventId: string;
  viewer: MemberRevision;
  candidate: MemberRevision;
  /** 校验方向、引用、即时问题与证据，无原文。 */
  revision: string;
}

interface MemberRevision {
  user_id: string;
  pub_no: number;
  consent_revision?: string;
  needs: { id: string; version: number }[];
}
