import type { ResourceKind } from "@jiaoji/schema";
import type { ProjectFact } from "../member-data";
import { needsVisible, safeText } from "./authorization";
import { addressedOffer, constrainedClaim, incompatible, supports, workText } from "./constraints";
import { relevance, seeksCompany, topics } from "./terms";
import type { EvidenceFact, NeedEvidence } from "./types";

interface Requested {
  text: string;
  category: ResourceKind | null;
  visible?: boolean;
}

export interface Quote {
  id: string;
  text: string;
  project?: true;
  projectTitle?: string;
  /** 只随匹配成功的那条可公开需要传给文案，搜索原话、队伍缺口和私密需要都不传。 */
  publicRequest?: string;
  direct?: boolean;
  category?: ResourceKind;
  terms: ReadonlySet<string>;
}

export function directions(needs?: NeedEvidence, intent?: string): Requested[] {
  // 即时提问若无效，不能改用另一个方向给人凑数。
  if (intent !== undefined) return safeText(intent) ? [{ text: intent, category: null }] : [];
  const visible = needsVisible(needs);
  return (needs?.rank ?? [])
    .filter((need) => need.version > 0 && safeText(need.text))
    .map(({ text, category }) => ({ text, category, visible }));
}

// 明写其他人分工时，只有单独标明本人负责的部分可以支持求助。
function personalLines(lines: string[]) {
  const others =
    /(?:由|归|交给)(?:队友|同事|伙伴|他人|别人|其他人)|^(?:我的)?(?:我们|团队|小组|队友|同事|他人|别人|其他人|朋友|公司|他们|她们|组员)/u;
  const parts = lines.flatMap((line) => line.split(/[，,]/u).map((part) => part.trim()));
  if (!parts.some((part) => others.test(part))) return lines;
  const mine = /^(?:由)?(?:我(?!们)|本人)/u;
  // 未标明归属的分句可能限定了本人的供给。不能删掉它再把前半句当成无条件承诺。
  if (parts.some((part) => mine.test(part) === others.test(part))) return [];
  const claims = parts.filter((part) => mine.test(part));
  return claims.length === 1 ? claims : [];
}

// 看板记录能证明参与，不能把队伍给出的简介当成个人的承诺。
function projectQuotes(id: string, { title, by, summary }: ProjectFact["project"]): Quote[] {
  const text = `《${title}》${by}`;
  const parts = summary.split(/[。！？；;\n，,]/u).map((part) => part.trim());
  const quotes: Quote[] = [{ id, text, project: true, projectTitle: text, terms: topics(title) }];
  for (const part of parts) {
    if (!part || part.length > 60) continue;
    quotes.push({
      id,
      text: `${text}，项目简介提到「${part}」`,
      project: true,
      projectTitle: text,
      terms: topics(part),
    });
  }
  return quotes;
}

function excerpts(fact: EvidenceFact & Partial<Pick<ProjectFact, "project">>): Quote[] {
  const { id, text, category, project } = fact;
  if (project && id.startsWith("p_")) {
    const { title, by, summary } = project;
    const record = `《${title}》${by}${summary ? "：" + summary : ""}`;
    return text.endsWith(record) && safeText(record) ? projectQuotes(id, project) : [];
  }
  if (fact.role !== "interest" && constrainedClaim(text)) return [];
  const direct = fact.role === "offer" && addressedOffer(text);
  const lines = text
    .split(/[。！；;\n]/u)
    .map((line) => line.trim())
    .filter(Boolean);
  const statements = fact.role === "interest" ? lines : personalLines(lines);
  return statements
    .filter((line) => !/[?？]/u.test(line))
    .filter(
      (line) =>
        !/(?:我|在|也|还|正)(?:想|希望|需要|缺|找)|互补|交换条件|他也需要|私下|需要找人|我还在学/u.test(
          line,
        ),
    )
    .map((line) => ({
      id,
      text: line,
      category,
      direct,
      terms: topics(fact.role === "interest" ? line : workText(line)),
    }));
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
      proof = request.visible ? { ...claim, publicRequest: request.text } : claim;
    }
  }
  return proof;
}

function interests(facts: readonly EvidenceFact[]) {
  return facts
    .filter((fact) => fact.role === "interest")
    .flatMap(excerpts)
    .filter(
      (quote) => !/不喜欢|没有兴趣|不感兴趣|没兴趣|不玩|不想|不再|不爱|讨厌/u.test(quote.text),
    );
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
        .map(({ text, visible }) => ({
          id: "",
          text,
          terms: topics(text),
          publicRequest: visible ? text : undefined,
        }))
    : interests(mine);
  const overlap = strongest(sources, candidate);
  if (!overlap) return null;
  return {
    candidate: { ...overlap.found, publicRequest: overlap.source.publicRequest },
    viewer: overlap.source.id ? overlap.source : null,
  };
}
