import { randomUUID } from "node:crypto";
import {
  newFactId,
  type MemberNeed,
  type ProfileCandidate,
  type ResourceKind,
} from "@jiaoji/schema";
import type { EvidenceSide, PairInput } from "../../src/evidence";
import type { FixturePerson, PairCase } from "./mutual-pairs";

type Fact = ProfileCandidate["cite"][number];

export function fact(text: string, role: Fact["role"] = "evidence"): Fact {
  const block = role === "interest" ? "interests" : role === "offer" ? "offers" : "experience";
  return { id: newFactId(), text, role, block };
}

export function needs(text: string, privateNeed = false, category: MemberNeed["category"] = null) {
  const signal: MemberNeed = { id: randomUUID(), text, category, version: 1 };
  return { rank: [signal], cite: privateNeed ? [] : [signal], hasPrivate: privateNeed };
}

export function side(person: FixturePerson): EvidenceSide {
  if (person.unavailable) return { profile: null };
  const record = fact(person.fact, person.role);
  const { need, privateNeed, category } = person;
  return {
    profile: { user_id: randomUUID(), pub_no: 1, rank: [record], cite: [record] },
    needs: need ? needs(need, privateNeed, category) : undefined,
  };
}

/** 只传当前场的资料，不夹带姓名、预期答案、以前的需要或解释。 */
export function pairInput({ viewer, candidate }: PairCase): PairInput {
  return { eventId: randomUUID(), viewer: side(viewer), candidate: side(candidate) };
}

export function pairOf(need: string, supply: string, role: Fact["role"] = "evidence"): PairInput {
  return {
    eventId: randomUUID(),
    viewer: side({ name: "问者", fact: "维护过天文观测记录", need }),
    candidate: side({ name: "答者", fact: supply, role }),
  };
}

/** 新旧快填并存。按可选字段构造，不要求历史记录凭空补出类别。 */
export function workshopOffer(supply?: ResourceKind, demand: ResourceKind | null = "equipment") {
  const pair = pairOf("想安排工坊参观", "可以安排工坊参观", "offer");
  const record = pair.candidate.profile!.rank[0]!;
  const offer = supply ? { ...record, category: supply } : record;
  pair.candidate.profile!.rank = [offer];
  pair.candidate.profile!.cite = [offer];
  pair.viewer.needs = needs("想安排工坊参观", false, demand);
  return pair;
}
