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
  return needs.rank.filter(
    (item) =>
      MemberNeed.safeParse(item).success &&
      usable(item.text) &&
      (!needs.memberTexts || needs.memberTexts.includes(item.text)),
  );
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
  const brief = shortened.length > 20 ? shortened.slice(0, 19).join("") + "…" : words;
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

function matched(asking: Side, answering: Side, mine: boolean): ApplicationTopic | undefined {
  const requests = asking.needs.flatMap(activeRequests);
  if (!requests.length) return;
  const facts = mine ? answering.facts.map(forComparison) : answering.facts.flatMap(experience);
  const proof =
    helpFor(requests, facts, answering.facts) ??
    (mine ? sharedInterest(requests, asking.facts, facts)?.candidate : undefined);
  const need = proof?.publicRequest;
  const support = answering.facts.find((fact) => fact.id === proof?.id);
  if (!need || !support) return;
  return {
    kind: mine ? "mine" : "theirs",
    label: label(need, mine),
    mine: mine ? need : support.text,
    theirs: mine ? support.text : need,
  };
}

export function chooseTopics(mine: Side, theirs: Side): Omit<ApplicationTopics, "revision"> {
  const direct = matched(mine, theirs, true);
  const reverse = matched(theirs, mine, false);
  const items: ApplicationTopic[] = [];
  if (direct) items.push(direct);
  if (reverse) items.push(reverse);
  items.push({
    kind: "hello",
    label: "只是想认识一下",
    mine: mine.facts[0]!.text,
    theirs: theirs.facts[0]!.text,
  });
  return { items, automatic: direct ? "mine" : null };
}

// 优先保留与需要相关的自述，以及已选中的那条依据。浏览器不接收全部候选事实。
function lines(side: Side, selected?: string, need?: string) {
  const texts = side.facts.map((item) => item.text);
  if (selected) texts.unshift(selected);
  if (need) texts.unshift(related(side.facts, need));
  return [...new Set(texts)].slice(0, 12);
}

export function material(mine: Side, theirs: Side, selection: ApplicationTopics) {
  const direct = selection.items.find((item) => item.kind === "mine");
  const reverse = selection.items.find((item) => item.kind === "theirs");
  return {
    mine: lines(mine, reverse?.mine, direct?.mine),
    theirs: lines(theirs, direct?.theirs, reverse?.theirs),
  };
}
