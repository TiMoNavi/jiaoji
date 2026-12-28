import { safeText } from "./authorization";
import { constrainedClaim, independentAction, supports, workText } from "./constraints";
import { relevance, topics } from "./terms";
import type { EvidenceCard, EvidenceFact, PairInput } from "./types";
import type { Quote } from "./proof";

type Surface = PairInput["surface"];
const fits = (text: string) => text.length <= 30 && safeText(text);
const segmenter = new Intl.Segmenter("zh-CN", { granularity: "word" });

// 分词器可能将一个词拆成相邻单字。整组使用，防止选到半个词。
function wordUnits(text: string) {
  const skip =
    /^(?:我|你|他|她|我们|大家|在|去|会|常|常常|经常|平时|喜欢|热爱|爱好|爱|对|用|的|地|了|也|和|与|或|及|还|想|要|找|同好)$/u;
  const words: string[] = [];
  let previousSingle = false;
  for (const { segment, isWordLike } of segmenter.segment(text)) {
    const word = isWordLike && !skip.test(segment) ? segment : "";
    const single = /^\p{Script=Han}$/u.test(word);
    if (single && previousSingle) words[words.length - 1] += word;
    else words.push(word);
    previousSingle = single;
  }
  return words;
}

function phrasesIn(text: string) {
  const phrases = new Set<string>();
  let run: string[] = [];
  for (const segment of wordUnits(text)) {
    if (!segment || (segment.length > 1 && !topics(segment).size)) {
      run = [];
      continue;
    }
    run = [...run.map((part) => part + segment), segment].filter((part) => part.length <= 12);
    for (const part of run) if (part.length >= 2) phrases.add(part);
  }
  return phrases;
}

/** 两边都按完整词核对，不用仅供排序的需要或检索时扩写的同义词。 */
function sharedWords(text: string, source?: string) {
  if (!source || constrainedClaim(source) || constrainedClaim(text)) return [];
  const original = phrasesIn(source);
  return [...phrasesIn(text)]
    .filter((part) => original.has(part) && topics(part).size)
    .sort((a, b) => b.length - a.length);
}

function currentNeed(text: string) {
  const action = text
    .trim()
    .replace(/[。！？]+$/u, "")
    .replace(/^我(?=想|要|在找|希望|需要)/u, "");
  if (/^(?:想|需要|希望|要|在找|缺|正在|准备|打算)/u.test(action)) return "你" + action;
  if (
    /^(?:找|学|借|搭|做|练|剪|拍|请教|校准|调试|了解|解决|优化|寻找|安排|核对|改进)/u.test(action)
  )
    return "你想" + action;
  return "你关注「" + action + "」";
}

// 只省去独立的场景状语。不省略否定、条件、时段和贡献者，也不从半句话补出经历。
function shorter(text: string) {
  const place = /^(?:在《[^》]{1,40}》[中里]|为[\p{Script=Han}]{2,12}?)(?=[\p{Script=Han}]{2}过)/u;
  if (/不|没有|未|仅|只|团队|同事|别人|队友|伙伴|若|但|条件|限制/u.test(text)) return text;
  return text.replace(place, "");
}

function statement(quote: Quote, person: "你" | "TA", short = false) {
  if (quote.projectTitle) return person + "参与了" + quote.projectTitle;
  const text = short ? shorter(quote.text) : quote.text;
  if (/我|本人|队友|团队|他人|别人|对方|你|您/u.test(text)) return person + "写「" + text + "」";
  return person + text;
}

function actionParts(quote: Quote) {
  const { text, category } = quote;
  if (quote.project || quote.direct || (category && !["skill", "experience"].includes(category)))
    return [];
  const caveat =
    /不|没|无权|未|仅|只|但|若|须|待|需要|要看|条件|限制|审批|根据|取决|看情况|协商|可能|团队|公司|同事|同学|别人|他|她|队友|伙伴|朋友|组员|由|转述/u;
  if (constrainedClaim(text) || caveat.test(text)) return [];
  const parts = text.split(/[，,]/u).map((part) => part.trim());
  const unfinished = /(?:和|与|或|的|及|后|前|并|再|为|包括|其中|如|但|[：:（(])$/u;
  return parts.length < 2 || parts.some((part) => unfinished.test(part)) ? [] : parts;
}

// 只在整条经历放不下时，从并列实作中选一条完整事实。不能把前一句的动作接到后一句的话题上。
function relevantAction(quote: Quote, request: string) {
  const parts = actionParts(quote);
  const step = /^(?:逐[\p{Script=Han}]|分步|依次|分别|反复).{4,}$/u;
  if (!parts.length || !parts.every((part) => independentAction(shorter(part)) || step.test(part)))
    return;
  const sought = topics(request);
  let best = 0;
  let found: Quote | undefined;
  for (const part of parts) {
    if (!independentAction(shorter(part)) || !supports(request, null, part)) continue;
    // 作品名能说明场景，不能替代本人的具体分工。
    const terms = topics(workText(shorter(part)));
    const score = relevance(sought, terms);
    if (score > best) {
      best = score;
      found = { ...quote, text: part, terms };
    }
  }
  return found;
}

function topicLine(quote: Quote, facts: string[]) {
  for (const topic of sharedWords(workText(quote.text), quote.publicRequest)) {
    const brief = facts.map((part) => `你关注${topic}，${part}`).find(fits);
    if (brief) return brief;
  }
}

// 核对身份等也会以动作起头。只省略明确的测量步骤，操作对象须是具体的测量项。
function measurementStep(part: string) {
  const step =
    /^(?:实地|现场|逐项)?(?:核对|复测|测量|检查|记录|验证|校准|对照|测试)(?:\p{Script=Han}{1,10}(?:处|内|间|前后)的)?(.+)$/u;
  const reading =
    /^(?:\p{Script=Han}{2})?(?:方向|角度|步长|距离|位置|坐标|信号|速度|温度|压力|读数|误差|偏差|差异)$/u;
  const target = step.exec(part)?.[1];
  return target && target.split("和").every((word) => reading.test(word));
}

// 首句本身要能支持请求，话题也只能取自这一句。
function jointOffer(quote: Quote, request: string) {
  const [first, ...steps] = actionParts(quote);
  if (!first || !/^(?:可以|能|愿意)(?:一起|共同|协助|帮忙).{2,}$/u.test(first)) return;
  const condition = /需|要|限|先|才|安排|负责|同意|费|押金|周|星期|时|午|晚|早|点|\d/u;
  if (steps.some((part) => !measurementStep(part) || condition.test(part))) return;
  if (!supports(request, null, first, quote.category)) return;
  const offer = { ...quote, text: first };
  return topicLine(offer, [statement(offer, "TA")]);
}

function focusedHelp(their: Quote, own: Quote | null) {
  if (!their.publicRequest || fits(statement(their, "TA"))) return;
  const action = relevantAction(their, their.publicRequest);
  if (!action) return;
  const goal = currentNeed(their.publicRequest);
  const facts = [statement(action, "TA"), statement(action, "TA", true)];
  const lines = facts.map((part) => goal + "，" + part);
  if (own) {
    const together = lines.map((line) => line + "，" + statement(own, "你")).find(fits);
    if (together) return together;
  }
  return lines.find(fits) ?? topicLine(action, facts);
}

function pairLine(their: Quote, own: Quote) {
  const first = statement(their, "TA");
  const second = statement(own, "你");
  const options = [
    first + "，" + second,
    first + "，" + statement(own, "你", true),
    statement(their, "TA", true) + "，" + second,
    statement(their, "TA", true) + "，" + statement(own, "你", true),
  ];
  const full = options.find(fits);
  if (full) return full;
  if (their.project) return;
  return sharedWords(workText(their.text), their.publicRequest)
    .map((word) => `可问TA${word}，${second}`)
    .find(fits);
}

// 只有首句能独立核实、后文仅说明方法和结果时才引用首句。其他情况只说明双方提过的话题。
function longEvidence(their: Quote, request: string) {
  if (their.text.length <= 30) return;
  const topic = sharedWords(workText(their.text), request)[0];
  if (!topic) return;
  const goal = currentNeed(request);
  const [first, method, outcome, ...extra] = actionParts(their);
  const how = /^(?:用|采用|通过|记录|采集|分析|对比|测量)\p{Script=Han}{4,12}$/u;
  const result =
    /^(?:改善|缓解|解决|修复|整理出|归纳出|形成|生成)\p{Script=Han}{2,12}(?:问题|异常|故障|误差|方案|路径|报告|文档|步骤)$/u;
  if (
    first &&
    method &&
    outcome &&
    !extra.length &&
    how.test(method) &&
    result.test(outcome) &&
    !/需|要|限|后|先|才|方可|资格|授权|负责|失败|无效|仍|中断|放弃/u.test(their.text) &&
    independentAction(shorter(first)) &&
    supports(request, null, first, their.category) &&
    sharedWords(workText(shorter(first)), request).includes(topic)
  ) {
    const line = goal + "，" + statement({ ...their, text: first }, "TA");
    if (fits(line)) return line;
  }
  const mention = goal + "，TA的资料也提到「" + topic + "」";
  return fits(mention) ? mention : undefined;
}

function shortHelp(their: Quote, surface: Surface) {
  const fact = statement(their, "TA");
  const request = their.publicRequest;
  if (request) {
    const goal = currentNeed(request);
    const line = [fact, statement(their, "TA", true)].map((part) => goal + "，" + part).find(fits);
    if (line) return line;
    const ask = request.match(
      /^(?:我)?(?:想|希望|需要)?找(?:会|能|擅长|懂)(.{2,12})的(?:人|队友|伙伴)$/u,
    );
    if (ask && fits(`你关注${ask[1]}，${fact}`)) return `你关注${ask[1]}，${fact}`;
    const brief = topicLine(their, [fact]) ?? jointOffer(their, request);
    if (brief) return brief;
  }
  const link = surface === "team" ? "可聊聊队里怎么分工" : "你可以先问问细节";
  if (fits(fact + "，" + link)) return fact + "，" + link;
  if (fits(fact)) return fact;
  if (their.project) return "TA有本场作品，可先问问具体分工";
  if (request) {
    const ask = currentNeed(request) + "，可以问问TA的做法";
    if (fits(ask)) return longEvidence(their, request) ?? ask;
  }
  return "可以对照你的需要，问问TA能参与哪一步";
}

export function helpCard(their: Quote, own: Quote | null, surface?: Surface): EvidenceCard {
  const line = focusedHelp(their, own) ?? (own && pairLine(their, own));
  const team = own && line && surface === "team" && fits(line + "，可聊分工");
  return {
    kind: own ? "mutual" : "help",
    reason: team ? line + "，可聊分工" : (line ?? shortHelp(their, surface)),
    fact_ids: [their.id],
    viewer_fact_ids: own ? [own.id] : [],
  };
}

function interests(their: Quote, own: Quote | null) {
  if (own) {
    const mine = own.text.replace(/^(?:我)?(?:喜欢|热爱|爱好)/u, "");
    const shared = mine && mine === their.text.replace(/^(?:我)?(?:喜欢|热爱|爱好)/u, "");
    const line = shared
      ? `你们都对「${mine}」感兴趣`
      : `你提到「${own.text}」，TA提到「${their.text}」`;
    if (fits(line)) return line;
  }
  if (their.publicRequest) {
    const line = currentNeed(their.publicRequest) + "，" + statement(their, "TA");
    if (fits(line)) return line;
  }
  const words = sharedWords(their.text, own?.text ?? their.publicRequest);
  const first = words[0];
  if (first) {
    const next = words.find((word) => their.text.split(first).some((rest) => rest.includes(word)));
    const common = "你们都提到「" + first + "」";
    const two = common + "和「" + next + "」";
    if (next && fits(two)) return two;
    if (fits(common)) return common;
  }
  const start = `TA提到「${their.text}」，你可以从兴趣聊起`;
  if (fits(start)) return start;
  return own ? "你们的兴趣有交集，可以先聊聊各自的玩法" : "可以先问问TA平时喜欢做什么";
}

export function interestCard(their: Quote, own: Quote | null): EvidenceCard {
  return {
    kind: "interest",
    reason: interests(their, own),
    fact_ids: [their.id],
    viewer_fact_ids: own ? [own.id] : [],
  };
}

/** 没有匹配证据时只说明来信，不替发件人解释来意。 */
export function invitationLine(facts: readonly EvidenceFact[]) {
  for (const role of ["offer", "evidence", "interest"]) {
    const [line] = facts
      .filter((fact) => fact.role === role)
      .map((fact) => `TA想认识你，资料里提到「${fact.text}」`)
      .filter(fits)
      .sort();
    if (line) return line;
  }
  return "TA向你发来认识请求，可以先看看个人说明书";
}
