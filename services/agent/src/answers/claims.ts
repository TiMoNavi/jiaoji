import type { ChartFact, ChartFacts, PeopleFacts } from "./evidence";
import { permitted } from "./evidence";
import { literals } from "./references";

const unsafe =
  /排名|名次|第一|最强|最好|最厉害|打分|评分|满分|[0-9０-９一二三四五六七八九十]+分(?:[，。]|$)|不会|不擅长|没能力|点开|点击|按钮|放进对话|已展示|工具已完成|[\uE000-\uF8FF]/u;
export function allowed(text: string) {
  return Boolean(text && Array.from(text).length <= 80 && permitted(text) && !unsafe.test(text));
}

// 只识别连接、建议与事实词。人名、技能、引文和数字必须能在获准材料中单独定位。
const joins =
  /[\s\p{P}]|关于|至于|其中|目前|现在|暂时|相关|分别|也|还|则|有|的|都|是|和|与|及|并且|又|另外|总共|共|一共|这里|这项|这一项|只|仅|本次|来自|从|上看|这次|在|这方面|里|过|了/gu;
const advice =
  /建议|不妨|可以|值得|适合|先|早点|当面|联系|交流|互相|一起|认识|聊一聊|聊聊|聊|谈谈|问问|问|具体|细节|经验|经历|怎么|如何|分工|合作|试试|进一步|一下|这点|从这里|开始|起|再|吧|一聊|了解|看|切入|入手/gu;
const context =
  /原话|提及|提到|提过|写道|写过|写了|写着|记录|资料|本人|经历|经验|相关|依据|条|自述|自己说|自己写|说过|说|人|位|成员|名|参加者|参与者|集中|实作|实际|有过|一项/gu;
const speaker = /TA|对方|你|全场|本场|这场/giu;
const quote = /「([^」\n]+)」|“([^”\n]+)”/gu;
const number = /[0-9０-９]+|[零〇一二两三四五六七八九十百千]+(?=\s*(?:人|位|名|次|条|项))/gu;

function neutral(text: string) {
  return !text.replace(joins, "").length;
}

function recommendation(fact: PeopleFacts["facts"][number], text: string) {
  if (!text.includes(fact.name)) return false;
  const nameRemoved = text.replace(fact.name, "");
  const cited = ["「" + fact.quote + "」", "“" + fact.quote + "”"].find((s) =>
    nameRemoved.includes(s),
  );
  const claim = fact.quote.replace(/[。！]$/u, "").replace(/^(?:我(?!们)|本人)/u, "");
  if (
    !cited &&
    (!claim ||
      !nameRemoved.includes(claim) ||
      /我们|团队|队友|别人|同事|朋友|你|他|她|转述/u.test(claim))
  )
    return false;
  const rest = nameRemoved.replace(cited ?? claim, "");
  if (fact.partial && !/比较接近|部分符合|方向接近|可以先问/u.test(rest)) return false;
  const link = rest.replace(
    /比较接近|方向接近|部分符合|TA|对方|写过|写了|写着|写道|提到过|提到|提过|说|推荐|找|考虑|这位|联系|本人|原话|提及/giu,
    "",
  );
  return neutral(link.replace(advice, ""));
}

export function checkRecommendation(data: PeopleFacts, text: string) {
  return allowed(text) && data.facts.some((fact) => recommendation(fact, text));
}

type Speaker = ChartFact["who"];
type State = { owner?: Speaker; previous?: ChartFact; action?: string; matched: Set<ChartFact> };
type Context = {
  data: ChartFacts;
  names: RegExp;
  words: string[];
  single?: Speaker;
  quoted?: string[];
};
const experience =
  /(?:实作|实际|实践|实战|实操|具体)(?:经验|经历|记录|案例|操作)|实作|做过的事|经验|经历/u;
const verb =
  /(?:参与|协助|组织|完成|调试|负责|设计|开发|制作|绘制|校准|搭建|编写|维护|测试|搭|画|写|修|调|做)(?:了|过)|负责/u;
const statement = /自述|自己说|自己写|本人说/u;

function attribution(text: string, state: State, context: Context) {
  const names = [...text.matchAll(speaker)].map(([who]) => {
    if (who === "你") return "你";
    return /ta|对方/iu.test(who) ? "TA" : "全场";
  });
  if (new Set(names).size > 1) return;
  return names[0] ?? state.owner ?? context.single;
}

function practiceAgrees(fact: ChartFact, action: string, quoted?: string[]) {
  if (!fact.practice) return false;
  const source = fact.quotes.find((q) => q.kind === "practice")?.quote;
  const part = source?.split(/[，。；,;！!]/u).find((s) => s.includes(fact.skill));
  const before = part?.slice(0, part.indexOf(fact.skill)) ?? "";
  if (/参与|协助/u.test(before) && /^(?:做过|做了)$/u.test(action))
    return !!source && !!quoted?.includes(source);
  if (experience.test(action) || /^(?:做过|做了)$/u.test(action)) return true;
  return before.includes(action.replace(/[过了]$/u, ""));
}

function amount(token: string) {
  const value = token.normalize("NFKC").replace(/两/u, "二");
  if (/^\d+$/u.test(value)) return Number(value);
  const digits = "零一二三四五六七八九";
  if (value === "十") return 10;
  if (/^[一二三四五六七八九]?十[一二三四五六七八九]?$/u.test(value)) {
    const [tens, units] = value.split("十");
    return 10 * (tens ? digits.indexOf(tens) : 1) + (units ? digits.indexOf(units) : 0);
  }
  return value.length === 1 ? digits.indexOf(value) : -1;
}

function correctQuantity(fact: ChartFact, text: string, action?: string) {
  const amounts = [...text.matchAll(number)];
  if (amounts.length !== 1 || /[-−+负半]/u.test(text)) return false;
  const [token] = amounts[0]!;
  const unit = text.slice(amounts[0]!.index + token.length).trimStart()[0] ?? "";
  if (fact.practice === undefined) return /[人名位]/u.test(unit) && amount(token) === fact.count;
  if (unit !== "条") return false;
  const expected = statement.test(text) ? fact.statement : action ? fact.practice : fact.count;
  return amount(token) === expected;
}

function supported(
  fact: ChartFact,
  text: string,
  action: string | undefined,
  numbered: boolean,
  quoted?: string[],
) {
  const self = statement.test(text);
  if (self && (action || !fact.statement || (fact.practice && (!numbered || /只|仅/u.test(text)))))
    return false;
  if (action && !practiceAgrees(fact, action, quoted)) return false;
  if (numbered) return correctQuantity(fact, text, action);
  return !!(action || self);
}

function allowedTerms(text: string, action?: string) {
  const body = action ? text.replace(action, "") : text;
  return neutral(body.replace(speaker, "").replace(number, "").replace(context, ""));
}

function quoteMatches(row: ChartFact, value: string | undefined, words: string, action?: string) {
  const source = row.quotes.find((item) => item.quote === value);
  if (!source) return false;
  if (action && (source.kind !== "practice" || !practiceAgrees(row, action))) return false;
  if (
    statement.test(words) &&
    (source.kind !== "statement" || (row.practice && /只|仅/u.test(words)))
  )
    return false;
  return true;
}

function reviewClause(clause: string, state: State, ctx: Context) {
  const citations = [...clause.matchAll(/[\uE000-\uF8FF]/gu)].map(
    ([key]) => ctx.words[key.charCodeAt(0) - 0xe000],
  );
  const remainder = clause.replace(/[\uE000-\uF8FF]/gu, "");
  const skills = remainder.match(ctx.names) ?? [];
  const words = remainder.replace(ctx.names, "");
  const owner = attribution(words, state, ctx);
  const numbered = !!words.match(number);
  if (!skills.length && !citations.length && !numbered)
    return state.matched.size > 0 && neutral(words.replace(advice, ""));
  if (!owner) return false;
  const rows = ctx.data.facts.filter((fact) => fact.who === owner);
  const verbFound = words.match(experience)?.[0] ?? words.match(verb)?.[0];
  const action = verbFound === "写过" || verbFound === "写了" ? undefined : verbFound;
  if (!allowedTerms(words, action)) return false;
  for (const value of citations) {
    const fact = rows.find((entry) => quoteMatches(entry, value, words, action));
    if (!fact) return false;
    state.matched.add(fact);
  }
  const names = skills.length ? skills : numbered && state.previous ? [state.previous.skill] : [];
  if (numbered && names.length !== 1) return false;
  for (const name of names) {
    const row = rows.find((fact) => fact.skill === name);
    const inherited =
      !action && !statement.test(words) && !numbered && state.owner === owner
        ? state.action
        : undefined;
    if (!row || !supported(row, words, action ?? inherited, numbered, ctx.quoted)) return false;
    state.matched.add(row);
    state.previous = row;
  }
  state.owner = owner;
  state.action = action;
  return true;
}

function statementParts(text: string) {
  return text
    .replace(/([\uE000-\uF8FF])(?=[\p{L}])/gu, "$1，")
    .split(/[，,、；;]/u)
    .filter(Boolean);
}

function restoreWords(text: string, words: string[]) {
  return text.replace(/[\uE000-\uF8FF]/gu, (key) => words[key.charCodeAt(0) - 0xe000]!);
}

export function verifyClaims(data: ChartFacts, text: string) {
  const words: string[] = [];
  const masked = text.replace(quote, (token) => {
    words.push(token);
    return String.fromCharCode(0xe000 + words.length - 1);
  });
  const names = literals(data.facts.map((item) => item.skill));
  const people = new Set(data.facts.map((item) => item.who));
  const ctx: Context = {
    data,
    names,
    words: words.map((word) => word.slice(1, -1)),
    single: people.size === 1 ? data.facts[0]?.who : undefined,
  };
  const state: State = { matched: new Set() };
  const kept: string[] = [];
  let badNumber = false;
  for (const sentence of masked.match(/[^。！？!?；\n]+[。！？!?；\n]?/gu) ?? []) {
    const trial = { ...state, matched: new Set(state.matched) };
    const plain = sentence.replace(/[。！？!?；\n]$/u, "");
    ctx.quoted = [...plain.matchAll(/[\uE000-\uF8FF]/gu)].map(
      ([key]) => ctx.words[key.charCodeAt(0) - 0xe000]!,
    );
    const safe =
      !/[？?]/u.test(sentence) &&
      statementParts(plain).every((part) => reviewClause(part, trial, ctx));
    if (!safe) {
      if (plain.replace(names, "").match(number)) badNumber = true;
      continue;
    }
    Object.assign(state, trial);
    kept.push(restoreWords(sentence, words));
  }
  return { text: kept.join("").trim(), matched: [...state.matched], badNumber };
}
