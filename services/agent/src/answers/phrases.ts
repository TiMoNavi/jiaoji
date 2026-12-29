import type { ChartFact, ChartFacts, PeopleFacts } from "./evidence";

const open = ["先看", "可以先看", "建议先看", "可以先认识", "可以找", "可以先找", "不妨先找"];
const written = ["写过", "写道", "写了", "写着", "提到", "提到过", "说"];
const delimiters = [
  ["「", "」"],
  ["“", "”"],
] as const;
const firstPerson =
  /^(?:我(?!们)|本人)?(?=曾|已|负责|参与|完成|做过|做了|开发过|调过|调试过|维护过|设计过|组织过|测试过|校准过|搭建过|写过|画过|修过|会|能|擅长|熟悉|喜欢|在)/u;

function fromQuote(who: string, quote: string) {
  const quoted = delimiters.flatMap(([left, right]) =>
    written.map((verb) => who + verb + left + quote + right),
  );
  // 不删条件和否定，不把“我们做的”说成一个人的成绩。
  const claim = quote.replace(/[。！]$/u, "");
  if (firstPerson.test(claim) && !/我们|团队|队友|别人|同事|朋友|你|他|她|转述/u.test(claim))
    quoted.push(who + claim.replace(firstPerson, ""));
  return quoted;
}

export function finishQuote(line: string) {
  return /[。！？.!?][」”]$/u.test(line) ? line : line + "。";
}

export function recommendations({ facts }: PeopleFacts) {
  const options: string[] = [];
  for (const { name, quote, partial } of facts) {
    const lines = fromQuote("TA", quote);
    const lead = partial
      ? [name + "比较接近", "可以先问问" + name]
      : [
          ...open.map((prefix) => prefix + name),
          "先和" + name + "聊聊",
          "可以先和" + name + "聊聊",
        ];
    for (const intro of lead)
      for (const line of lines) options.push(finishQuote(intro + "，" + line));
    if (!partial) options.push(...fromQuote(name, quote).map(finishQuote));
  }
  return options;
}

function eventFacts({ skill, count }: ChartFact) {
  const options: string[] = [];
  for (const title of [skill, "「" + skill + "」", "“" + skill + "”"]) {
    for (const line of ["人写了", "人提到", "人提到了", "人写过", "人提过"]) {
      const number = count + line;
      options.push("全场有" + number + title, "有" + number + title, number + title);
      options.push(title + "有" + number, title + "全场有" + number);
    }
  }
  return options;
}

function personalFacts(item: ChartFact) {
  const { who, skill, count, practice, statement, quotes } = item;
  const options = quotes.flatMap((q) => (q.kind === "practice" ? fromQuote(who, q.quote) : []));
  const subject = who + "的" + skill;
  if (practice) {
    options.push(who + "有" + skill + "的实作经历");
    options.push(subject + "有" + practice + "条做过的记录", subject + "有实际经历");
  }
  if (statement && !practice) {
    options.push(subject + "目前只有自述", subject + "只有本人自述", subject + "是本人自述");
    options.push(subject + "只有自述", subject + "目前只有本人自述");
  }
  if (practice && statement)
    options.push(subject + "有" + count + "条依据，其中" + practice + "条是做过的事");
  return options;
}

function notes(data: ChartFacts, item: ChartFact) {
  const { who, skill, count, practice } = item;
  if (who === "全场") return eventFacts(item);
  const lines = personalFacts(item);
  if (data.kind === "person" && !practice)
    lines.push(skill + "目前只有本人自述", skill + "目前只有自述", skill + "只有自述");
  const reason = practice ? "写了做过的事" : "目前只有自述";
  lines.push(who + "的" + skill + "有" + count + "条依据，" + reason);
  return lines;
}

// 同一条经历可能同时写了“负责甲，参与乙”。按技能所在分句判断，不能把协助说成主导。
function experience({ quotes, skill }: ChartFact) {
  const quote = quotes.find((item) => item.kind === "practice")?.quote;
  const clause = quote?.split(/[，,。；;！!]/u).find((part) => part.includes(skill));
  const before = clause?.slice(0, clause.indexOf(skill));
  if (before?.includes("协助")) return "协助过";
  if (before?.includes("参与")) return "参与过";
  return "做过";
}

function preferred(data: ChartFacts, item: ChartFact) {
  const { who, skill, count, practice } = item;
  if (who === "全场") return "全场有" + count + "人写了" + skill;
  if (practice) return who + experience(item) + skill;
  return (data.kind === "pair" ? who + "的" : "") + skill + "目前只有自述";
}

function counted(item: ChartFact) {
  const { who, skill, count, practice, statement } = item;
  if (who === "全场") return "全场有" + count + "人写了" + skill;
  const amount =
    practice && statement
      ? count + "条依据，其中" + practice + "条是做过的事，" + statement + "条是自述"
      : practice
        ? practice + "条做过的记录"
        : count + "条自述，还没写具体经历";
  return who + "的" + skill + "有" + amount;
}

export function chartPhrases(data: ChartFacts) {
  return data.facts.flatMap((fact, row) =>
    [preferred(data, fact), counted(fact), ...notes(data, fact)].map((text, index) => ({
      text,
      row,
      preferred: index === 0,
      counted: index === 1,
    })),
  );
}
