import {
  getBlock,
  type ProfileCandidate,
  type SkillChart,
  type SkillEvidence,
} from "@jiaoji/schema";
import { authorized, safeText } from "../evidence/authorization";
import { constrainedClaim, independentAction } from "../evidence/constraints";

type Fact = ProfileCandidate["cite"][number];
type Row = SkillChart["rows"][number];
type Kind = SkillChart["kind"];
type Item = { fact: Fact; clause: string; labels: string[]; kind: SkillEvidence["kind"] };

function labelKey(text: string) {
  return text.normalize("NFKC").trim().toLowerCase();
}

// 图中用本人写过的标签或短语。兴趣、意愿、别人的事和只有排序权限的内容都不推成技能。
const indirect =
  /想(?:要|学|找|认识|做|试)|希望|愿意|打算|需要|感兴趣|计划|求助|正在学|初学|刚学|自学中|新手|入门|旁听|参观|听说|看过|去过|接触过|看别人|队友|他人|同事|别人|(?:^|[，、。])(?:我的?)?(?:团队|我们)|[?？]/u;
const action =
  /^(?:我|本人)?(?:在[^在，、。]{1,18}[中里]|为[\p{Script=Han}]{2,10}?)?(?:独立|曾经|曾|已)?(?:负责|参与|完成|做过|做了|(?:搭建|开发|绘制|编写|制作|维护|校准|调试|实现|组织|解决|设计|协助|排查|测试|写|画|带|调|修)[过了])/u;
const preface =
  /^(?:我|本人)?(?:能帮你|可以帮你|擅长|可以|能做|会做|可提供|提供|熟悉|掌握|会|能|帮你|主攻|专注于)(?:做|帮忙)?/u;

function performed(text: string) {
  return independentAction(text) || action.test(text);
}

function unattributed(clause: string) {
  const report =
    /负责|参与|完成|(?:[做写拍剪画录教带搭修讲调测建]|设计|开发|制作|编写|绘制|组织|测试|调试)[过了]/u;
  return report.test(clause) && !performed(clause);
}

// 只在连接词上拆开，保留“和声”“参与”“协调”等完整词。
const words = new Intl.Segmenter("zh", { granularity: "word" });
function normalizeClause(text: string) {
  const clause = text.trim();
  const joined = clause.replace(/^(我|本人)?(?:同时|而且|并且|另外|也|还|又|但)/u, "$1");
  return performed(joined) || preface.test(joined) ? joined : clause;
}

// “负责、参与、完成”后可以接助词。只去掉单独成词的助词，保留“了解、过程、过渡”等词。
function withoutAction(clause: string) {
  const prefix = action.exec(clause)?.[0];
  if (!prefix) return clause;
  const rest = clause.slice(prefix.length);
  if (/[了过]$/u.test(prefix) || !/^[了过着]/u.test(rest)) return rest;
  // ICU 会把这两个名词的首字单独切出。“负责过场地搭建”里的“过”仍是助词。
  if (rest.startsWith("过场动画") || rest.startsWith("过山车")) return rest;
  const next = words.segment(clause).containing(prefix.length);
  return next?.index === prefix.length && next.segment.length === 1 ? rest.slice(1) : rest;
}

function labelsFor(clause: string) {
  const label = withoutAction(clause).replace(preface, "").trim();
  if (label.length < 2 || label.length > 24 || /^[\d\p{P}\s]+$/u.test(label)) return [];
  return [label];
}

// “做过甲和乙”里乙沿用实作。“做过甲，也会乙”里乙重新按自述算。引文仍是同一条完整原话。
function partsOf(fact: Fact, clauses: string[]) {
  const items: Item[] = [];
  let kind: SkillEvidence["kind"] | undefined;
  for (const clause of clauses) {
    if (performed(clause)) kind = "practice";
    else if (preface.test(clause)) kind = "statement";
    const tags = fact.tags?.filter((tag) => containsTerm(clause, tag) && safeText(tag)) ?? [];
    if (!kind && fact.role !== "offer" && !tags.length) continue;
    const labels = tags.length ? tags : labelsFor(clause);
    items.push({ fact, clause, labels, kind: kind ?? "statement" });
  }
  return items;
}

// 实作和自述都可以写在可提供、近况或经历里。出处、否定、意愿和转述按整条事实核对。
function describe(fact: Fact): Item[] {
  const { role, text, category } = fact;
  if (constrainedClaim(text) || indirect.test(text)) return [];
  if (category && !["skill", "experience"].includes(category)) return [];
  if (!["offer", "identity", "now", "evidence"].includes(role)) return [];
  const groups = Array.from(words.segment(text), ({ segment }) =>
    /^(?:以及|和|与)$/u.test(segment) ? "、" : segment,
  )
    .join("")
    .split(/[，,。；;：:\n]/u)
    .map((part) => part.split("、").map(normalizeClause).filter(Boolean));
  if (groups.some((parts) => parts.some(unattributed))) return [];
  return groups.flatMap((parts) => partsOf(fact, parts));
}

function items(profile: ProfileCandidate) {
  const allowed = new Set(authorized(profile).quotable.map((fact) => fact.id));
  return profile.cite.flatMap((fact) => (allowed.has(fact.id) ? describe(fact) : []));
}

function containsTerm(text: string, term: string) {
  const at = text.indexOf(term);
  if (at < 0) return false;
  const token = /[a-z\d+#]/i;
  const before = text.at(at - 1) ?? "";
  const after = text.at(at + term.length) ?? "";
  if (at > 0 && token.test(before) && token.test(term[0]!)) return false;
  return !token.test(after) || !token.test(term.at(-1)!);
}

// 只给经历关联本人明确列出的词，不能把单列的“技能10”或“JavaScript”并入其他标签。
function supported(item: Item, terms: Set<string>) {
  const { clause, labels, kind } = item;
  if (kind === "statement") return labels;
  const explicit = [...terms].filter((term) => term.length > 1 && containsTerm(clause, term));
  if (!labels.length) return explicit;
  return labels.flatMap((label) => {
    if (terms.has(label)) return [label];
    const known = explicit.filter((term) => containsTerm(label, term));
    return known.length ? known : [label];
  });
}

// 一句经历可以支持多个本人列出的技能，同一个事实在同一项内只计一次。
function collect(rows: Map<string, Row>, profile: ProfileCandidate) {
  const facts = items(profile);
  const terms = new Set(facts.flatMap((item) => (item.kind === "statement" ? item.labels : [])));
  for (const item of facts) {
    const { fact, kind } = item;
    for (const skill of new Set(supported(item, terms))) {
      const key = labelKey(skill);
      const row = rows.get(key) ?? { skill, evidence: [], count: 0 };
      const prior = row.evidence.find(
        (entry) => entry.person_id === profile.user_id && entry.fact_id === fact.id,
      );
      if (prior) {
        if (kind === "practice") prior.kind = kind;
      } else {
        const block = getBlock(fact.block)?.label ?? "个人说明书";
        row.evidence.push({
          person_id: profile.user_id,
          fact_id: fact.id,
          quote: fact.text,
          kind,
          source: "已发布画像 · " + block,
        });
        rows.set(key, row);
      }
    }
  }
}

function tally(row: Row, kind: Kind) {
  const count =
    kind === "event"
      ? new Set(row.evidence.map((item) => item.person_id)).size
      : row.evidence.length;
  return { ...row, count };
}

export function chartRows(profiles: ProfileCandidate[], kind: Kind) {
  const rows = new Map<string, Row>();
  for (const source of profiles) collect(rows, source);
  const result = [...rows.values()].map((row) => tally(row, kind));
  if (kind === "event")
    result.sort((a, b) => b.count - a.count || a.skill.localeCompare(b.skill, "zh"));
  return result.slice(0, 60);
}
