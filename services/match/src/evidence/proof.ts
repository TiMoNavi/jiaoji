import type { ResourceKind } from "@jiaoji/schema";
import type { ProjectFact } from "../member-data";
import { safeText } from "./authorization";
import { addressedOffer, incompatible, supports } from "./constraints";
import { relevance, seeksCompany, topics } from "./terms";
import type { EvidenceFact, NeedSignal } from "./types";

interface Requested {
  text: string;
  category: ResourceKind | null;
}

export interface Quote {
  id: string;
  text: string;
  project?: true;
  direct?: boolean;
  category?: ResourceKind;
  terms: ReadonlySet<string>;
}

export function directions(needs: readonly NeedSignal[], intent?: string): Requested[] {
  // 即时提问若无效，不能改用另一个方向给人凑数。
  if (intent !== undefined) return safeText(intent) ? [{ text: intent, category: null }] : [];
  return needs.filter((need) => need.version > 0 && safeText(need.text));
}

// 看板记录能证明参与，不能把队伍给出的简介当成个人的承诺。
function projectQuotes(id: string, { title, by, summary }: ProjectFact["project"]): Quote[] {
  const text = `《${title}》${by}`;
  const parts = summary.split(/[。！？；;\n，,]/u).map((part) => part.trim());
  const quotes: Quote[] = [{ id, text, project: true, terms: topics(title) }];
  for (const part of parts) {
    if (!part || part.length > 60) continue;
    quotes.push({
      id,
      text: `${text}，项目简介提到「${part}」`,
      project: true,
      terms: topics(part),
    });
  }
  return quotes;
}

function excerpts(fact: EvidenceFact & Partial<Pick<ProjectFact, "project">>): Quote[] {
  const { id, text, category, project } = fact;
  if (project && id.startsWith("p_")) return projectQuotes(id, project);
  const direct = fact.role === "offer" && addressedOffer(text);
  return text
    .split(/[。！？；;\n]/u)
    .flatMap((line) => (line.length > 100 ? line.split(/[，,]/u) : [line]))
    .map((line) => line.trim())
    .filter((line) => line && line.length <= 100)
    .filter(
      (line) =>
        !/(?:我|在|也|还|正)(?:想|希望|需要|缺|找)|互补|交换条件|他也需要|私下|需要找人|我还在学/u.test(
          line,
        ),
    )
    .map((line) => ({ id, text: line, category, direct, terms: topics(line) }));
}

function supportsRequest(request: Requested, claim: Quote) {
  if (!claim.project)
    return supports(request.text, request.category, claim.text, claim.category, claim.direct);
  if (
    request.category ||
    /导师|教练|讲师|教学|授课|培训|借|求职|招聘|赞助|采购/u.test(request.text)
  )
    return false;
  return supports(request.text, null, `署名参与过${claim.text}`);
}

function strongest(sources: readonly Quote[], available: readonly Quote[]) {
  let match: { source: Quote; found: Quote } | null = null;
  let best = 0;
  for (const source of sources) {
    for (const found of available) {
      const score = relevance(source.terms, found.terms);
      if (score <= best) continue;
      best = score;
      match = { source, found };
    }
  }
  return match;
}

export function helpFor(
  requests: readonly Requested[],
  facts: readonly EvidenceFact[],
  availability: readonly EvidenceFact[],
) {
  if (!requests.length || !facts.length) return null;
  const claims = facts.filter((f) => f.role === "evidence" || f.role === "offer").flatMap(excerpts);
  let proof: Quote | null = null;
  let best = 0;
  for (const request of requests) {
    if (incompatible(request.text, availability)) continue;
    const sought = topics(request.text);
    for (const claim of claims) {
      const score = relevance(sought, claim.terms);
      if (score <= best || !supportsRequest(request, claim)) continue;
      best = score;
      proof = claim;
    }
  }
  return proof;
}

function interests(facts: readonly EvidenceFact[]) {
  return facts
    .filter((fact) => fact.role === "interest")
    .flatMap(excerpts)
    .filter((quote) => !/不喜欢|没有兴趣|不玩|不想|不再/u.test(quote.text));
}

/** 有具体任务时，不能拿两人的共同爱好来顶替。 */
export function sharedInterest(
  requests: readonly Requested[],
  mine: readonly EvidenceFact[],
  theirs: readonly EvidenceFact[],
) {
  const candidate = interests(theirs);
  if (!candidate.length) return null;
  const sources = requests.length
    ? requests
        .filter((request) => seeksCompany(request.text) && !incompatible(request.text, theirs))
        .map(({ text }) => ({ id: "", text, terms: topics(text) }))
    : interests(mine);
  const overlap = strongest(sources, candidate);
  if (!overlap) return null;
  return { candidate: overlap.found, viewer: overlap.source.id ? overlap.source : null };
}
