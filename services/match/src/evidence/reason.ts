import { safeText } from "./authorization";
import { topics } from "./terms";
import type { EvidenceCard, EvidenceFact, PairInput } from "./types";
import type { Quote } from "./proof";

type Surface = PairInput["surface"];
const fits = (text: string) => text.length <= 30 && safeText(text);
const segmenter = new Intl.Segmenter("zh-CN", { granularity: "word" });

/** 只有双方原句都能引用时，才可以从中找重复出现的完整词。 */
function sharedWords({ publicRequest, text }: Quote) {
  if (!publicRequest) return [];
  const phrases = new Set<string>();
  let previous = "";
  for (const { segment } of segmenter.segment(text)) {
    if (segment.length < 2 || !publicRequest.includes(segment) || !topics(segment).size) {
      previous = "";
      continue;
    }
    if (previous && publicRequest.includes(previous + segment)) phrases.add(previous + segment);
    phrases.add(segment);
    previous = segment;
  }
  return [...phrases].sort((a, b) => b.length - a.length);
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
  return sharedWords(their)
    .map((word) => `可问TA${word}，${second}`)
    .find(fits);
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
    for (const topic of sharedWords(their)) {
      const brief = `你关注${topic}，${fact}`;
      if (fits(brief)) return brief;
    }
  }
  const link = surface === "team" ? "可聊聊队里怎么分工" : "你可以先问问细节";
  if (fits(fact + "，" + link)) return fact + "，" + link;
  if (fits(fact)) return fact;
  if (their.project) return "TA有本场作品，可先问问具体分工";
  if (request) {
    const ask = currentNeed(request) + "，可以问问TA的做法";
    if (fits(ask)) return ask;
  }
  return "可以对照你的需要，问问TA能参与哪一步";
}

export function helpCard(their: Quote, own: Quote | null, surface?: Surface): EvidenceCard {
  const both = own && pairLine(their, own);
  const team = both && surface === "team" && fits(both + "，可聊分工");
  return {
    kind: own ? "mutual" : "help",
    reason: team ? both + "，可聊分工" : (both ?? shortHelp(their, surface)),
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
  for (const fact of facts) {
    if (!["offer", "evidence", "interest"].includes(fact.role)) continue;
    const line = `TA想认识你，资料里提到「${fact.text}」`;
    if (fits(line)) return line;
  }
  return "TA向你发来认识请求，可以先看看个人说明书";
}
