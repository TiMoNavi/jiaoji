import { createHash } from "node:crypto";
import {
  isDraftSource,
  MemberNeed,
  type ApplicationTopic,
  type ApplicationTopics,
  type ProfileCandidate,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { authorized, needsVisible, safeText } from "../evidence/authorization";
import { constrainedClaim, independentAction } from "../evidence/constraints";
import { helpFor, sharedInterest } from "../evidence/proof";
import { relevance, topics } from "../evidence/terms";
import type { EvidenceFact } from "../evidence/types";
import { matchContext } from "../types";
import { modelFact } from "../verify";
import type { Frame } from "./access";
import type { DiscoveryOptions } from "./options";
import { eventNeed } from "./quotable";

type Side = { facts: EvidenceFact[]; needs: MemberNeed[] };
const preference = ["now", "evidence", "offer", "identity", "interest", "style"];

function byContext(a: EvidenceFact, b: EvidenceFact) {
  return preference.indexOf(a.role) - preference.indexOf(b.role) || a.id.localeCompare(b.id);
}

function usable(text: string) {
  return text.length <= 500 && !/[\r\n]/u.test(text) && isDraftSource(text) && safeText(text);
}

// 本场需要与画像分开授权。读取服务按当前入场号、有效期和在场身份筛选，不能拿排序结果补引用。
async function currentNeeds(options: DiscoveryOptions, reader: Frame, author: string) {
  const result = await options.needs.evidence(reader.actor, reader.event.id, [author]);
  const needs = eventNeed(reader.event, result.get(author));
  if (!needs || !needsVisible(needs)) return [];
  // 存储返回的先后不是授权变化，同一批原话换序不应该令正在编辑的版本失效。
  return needs.rank
    .filter(
      (item) =>
        MemberNeed.safeParse(item).success &&
        usable(item.text) &&
        (!needs.memberTexts || needs.memberTexts.includes(item.text)),
    )
    .sort((a, b) => a.id.localeCompare(b.id));
}

export async function applicationSide(
  options: DiscoveryOptions,
  reader: Frame,
  person: ProfileCandidate,
): Promise<Side> {
  const context = matchContext(reader.event);
  const facts = authorized(person)
    .quotable.filter((fact) => usable(fact.text) && modelFact(fact, context)?.text === fact.text)
    .sort(byContext);
  if (!facts.length)
    throw new AppError("conflict", "暂时没有双方都能引用的资料，你可以自己写申请理由。");
  const needs = await currentNeeds(options, reader, person.user_id);
  return { facts, needs };
}

function related(facts: EvidenceFact[], need: string) {
  const wanted = topics(need);
  const score = (fact: EvidenceFact) => relevance(wanted, topics(fact.text));
  return facts.reduce((best, next) => (score(next) > score(best) ? next : best)).text;
}

function label(need: string, mine: boolean) {
  const words = need.replace(/^(?:本人|我)(?!们|的)/u, "").replace(/[。！？?!]$/u, "");
  const shortened = Array.from(words);
  const brief =
    shortened.length > 20
      ? shortened.slice(0, 8).join("") + "…" + shortened.slice(-11).join("")
      : words;
  if (/^(?:想|希望|需要|在找|正在找|找|缺)/u.test(brief)) return (mine ? "我" : "TA ") + brief;
  return (mine ? "我想聊" : "TA 想聊") + brief;
}

const closed =
  /不(?:再|太|用|想|需|要|找|缺|求|希望|考虑|打算|接受|必|是|感兴趣)|无(?:需|须|意|求)|(?:没(?:有)?|未曾|并非)(?:想|打算|希望|考虑|需要|需求|意向|准备|计划|在找)|已经?(?:有人|找到|完成|解决|处理|搞定|不缺|做好|做完|弄好)|(?:解决|完成|找到|搞定|取消|不缺|够用|过期|做好|做完|弄好)了|别(?:再|找|来|帮)|暂缓|暂停|取消|谢绝|并非|拒绝|放弃/u;
const conditional =
  /只限|只有|仅限|限于|仅在|只在|必须|务必|需要先|得先|如果|除非|前提|条件|才能|要求|限定|须经|需先|仅接受|只能|至少|至多/u;
const seeking = /想|找|请|求|需要|希望|缺|招募|寻找|帮忙|一起/u;

// 仅保留明确的求助分句。后面的取消也可能指前文，不能只截掉否定词。
function activeRequests({ text, category }: MemberNeed) {
  if (conditional.test(text)) return [];
  const clauses = text
    .split(/[，,。！？!；;]/u)
    .map((part) => part.trim())
    .filter(Boolean);
  const start = clauses.findLastIndex(
    (clause) => closed.test(clause) || /算了|作罢|暂时不|先不|已搁置/u.test(clause),
  );
  const current = clauses.slice(start + 1);
  // 时间是求助条件的一部分。不能截掉再判断对方是否有空。
  if (/(?:周|星期|礼拜)[一二三四五六日天末]|上午|下午|晚上|中午|\d{1,2}[:：]\d{2}/u.test(text))
    return start < 0 ? [{ text, category, visible: true }] : [];
  const explicit = current.filter((part) => seeking.test(part));
  const active = start >= 0 || explicit.length ? explicit : current;
  return active.map((text) => ({ text, category, visible: true }));
}

// 申请话题也认“我给某物打样过……”这样的实作表述。仅在对照时归一，引用仍按编号取原话。
function forComparison(fact: EvidenceFact) {
  if (fact.role !== "evidence" || !/^(?:我|本人)/u.test(fact.text)) return fact;
  const text = fact.text
    .replace(/^(我|本人)给([\p{L}]{2,12})(?=\p{L}{1,2}过)/u, "$1为$2")
    .replace(/(?:打样|试制|打版)过/u, "制作过");
  return { ...fact, text };
}

function performed(text: string) {
  if (independentAction(text)) return true;
  // “为…绘制过”“在…录制过”的场景前缀由 helpFor 再按归属规则检查。
  if (!/^(?:我|本人)?(?:曾|为|在|署名)/u.test(text)) return false;
  for (let start = 1; start < Math.min(text.length, 18); start++)
    if (independentAction(text.slice(start))) return true;
  return false;
}

function experience(fact: EvidenceFact) {
  if (fact.role !== "evidence" && fact.role !== "offer") return [];
  if (
    constrainedClaim(fact.text) ||
    /队友|团队|小组|同事|搭档|伙伴|其他人|公司|我们|他们|她们/u.test(fact.text)
  )
    return [];
  return fact.text
    .split(/[，,。！!；;]/u)
    .map((text) => forComparison({ ...fact, text: text.trim() }))
    .filter((line) => performed(line.text));
}

type Author = NonNullable<ApplicationTopic["need_by"]>;
type Candidate = {
  item: ApplicationTopic;
  request: string;
  subject: string;
  coverage: number;
  overlap: number;
};

function subjectOf(need: string) {
  return need
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "")
    .replace(/^(?:本人|我)(?:也|还)?(?=想|希望|找|需|请|求|缺)/u, "");
}

function identify(item: Omit<ApplicationTopic, "id">): ApplicationTopic {
  const digest = createHash("sha256").update(JSON.stringify(item)).digest("base64url");
  return { ...item, id: "t_" + digest.slice(0, 20) };
}

function candidates(asking: Side, answering: Side, author: Author): Candidate[] {
  const mine = author === "mine";
  const facts = mine ? answering.facts.map(forComparison) : answering.facts.flatMap(experience);
  const evidence = new Map(answering.facts.map((fact) => [fact.id, fact]));
  const found: Candidate[] = [];
  for (const request of asking.needs.flatMap(activeRequests)) {
    const proof =
      helpFor([request], facts, answering.facts) ??
      (mine ? sharedInterest([request], asking.facts, facts)?.candidate : undefined);
    if (!proof?.publicRequest) continue;
    const support = evidence.get(proof.id);
    if (!support) continue;
    const need = proof.publicRequest;
    const wanted = topics(need);
    const shared = [...wanted].filter((term) => proof.terms.has(term));
    if (!shared.length) continue;
    const item = identify({
      need_by: author,
      label: label(need, mine),
      mine: mine ? need : support.text,
      theirs: mine ? support.text : need,
    });
    found.push({
      item,
      request: subjectOf(need),
      subject: JSON.stringify(shared.sort()),
      coverage: shared.length / wanted.size,
      overlap: shared.length,
    });
  }
  return found;
}

function bestFirst(a: Candidate, b: Candidate) {
  return b.coverage - a.coverage || b.overlap - a.overlap || a.item.id.localeCompare(b.item.id);
}

export function chooseTopics(mine: Side, theirs: Side): Omit<ApplicationTopics, "revision"> {
  const pool = [...candidates(mine, theirs, "mine"), ...candidates(theirs, mine, "theirs")].sort(
    bestFirst,
  );
  // 本人有匹配时必须给出它。余下位置按双方真实匹配度竞争，也可以来自同一位。
  const first = pool.find(({ item }) => item.need_by === "mine") ?? pool[0];
  const items: ApplicationTopic[] = [];
  if (first) {
    items.push(first.item);
    const next = pool.find(
      (other) =>
        other.subject !== first.subject &&
        other.request !== first.request &&
        other.item.label !== first.item.label,
    );
    if (next) items.push(next.item);
  }
  items.push(
    identify({
      label: "只是想认识一下",
      mine: mine.facts[0]!.text,
      theirs: theirs.facts[0]!.text,
    }),
  );
  const automatic = items.find((item) => item.need_by === "mine")?.id ?? null;
  return { items, automatic };
}

// 先留出各项所用原话的位置，不能被未选中的前十二条经历挤掉。
function lines(side: Side, owner: Author, items: ApplicationTopic[]) {
  const context = items
    .filter((item) => item.need_by === owner)
    .map((item) => related(side.facts, item[owner]));
  const quotes = items.filter((item) => item.need_by !== owner).map((item) => item[owner]);
  // 内部接口按该方需求的先后保留对应自述；两项用同一条时也要各占一位。
  const rest = new Set([...quotes, ...side.facts.map((fact) => fact.text)]);
  for (const text of context) rest.delete(text);
  return [...context, ...rest].slice(0, 12);
}

export function material(mine: Side, theirs: Side, selection: ApplicationTopics) {
  return {
    mine: lines(mine, "mine", selection.items),
    theirs: lines(theirs, "theirs", selection.items),
  };
}
