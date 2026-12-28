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
type Item = { fact: Fact; labels: string[]; kind: SkillEvidence["kind"] };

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

// 可提供、近况、经历等栏目里都可能有实作或转述，不能只按栏目判定。
function unattributed(text: string) {
  return text.split(/[，、,。；;：:\n]/u).some((part) => {
    const sentence = part.trim();
    const report =
      /负责|参与|完成|(?:[做写拍剪画录教带搭修讲调测建]|设计|开发|制作|编写|绘制|组织|测试|调试)[过了]/u;
    return report.test(sentence) && !performed(sentence);
  });
}

// 只在连接词上拆开，保留“和声”“参与”“协调”等完整词。
const words = new Intl.Segmenter("zh", { granularity: "word" });
function phrases(text: string) {
  const separated = Array.from(words.segment(text), ({ segment }) =>
    /^(?:以及|和|与)$/u.test(segment) ? "、" : segment,
  ).join("");
  return separated
    .split(/[，、,。；;：:\n]/u)
    .map((part) => part.trim().replace(action, "").replace(preface, "").trim())
    .filter((term) => term.length >= 2 && term.length <= 24 && !/^[\d\p{P}\s]+$/u.test(term));
}

function describe(fact: Fact): Item | undefined {
  const { role, text, category } = fact;
  if (constrainedClaim(text) || indirect.test(text) || unattributed(text)) return;
  if (category && !["skill", "experience"].includes(category)) return;
  if (!["offer", "identity", "now", "evidence"].includes(role)) return;
  const tags = fact.tags?.filter((tag) => text.includes(tag) && safeText(tag)) ?? [];
  const practice = performed(text.trim());
  if (!practice && !tags.length && role !== "offer" && !preface.test(text)) return;
  const labels = tags.length ? tags : phrases(text);
  return { fact, labels, kind: practice ? "practice" : "statement" };
}

function items(profile: ProfileCandidate) {
  const allowed = new Set(authorized(profile).quotable.map((fact) => fact.id));
  return profile.cite.flatMap((fact) => (allowed.has(fact.id) ? (describe(fact) ?? []) : []));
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
  const { fact, labels, kind } = item;
  if (kind === "statement") return labels;
  const explicit = [...terms].filter((term) => term.length > 1 && containsTerm(fact.text, term));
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
      if (
        !row.evidence.some(
          (entry) => entry.person_id === profile.user_id && entry.fact_id === fact.id,
        )
      ) {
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
