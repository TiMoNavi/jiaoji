import {
  permitted,
  type ChartFact,
  type ChartFacts,
  type Evidence,
  type PeopleFacts,
} from "./evidence";
import { skillCountQuestion } from "../event-question";
import { expandPassage, referencePassage, type Passage } from "./references";
import { reviewed, type Reviewer } from "./reviewer";
export { chartEvidence, peopleEvidence } from "./evidence";
export type { Passage } from "./references";

const nothing = "这方面大家写得不多，我说不准。你可以换个角度问我，或者直接去问本人。";

// 兜底只在核对没通过时出现。照样说成完整的话，不拼接名字和引号。
function introduce({ facts }: PeopleFacts) {
  const [person] = facts;
  if (!person) return nothing;
  const start = person.partial
    ? person.name + "和你要的不完全一样，不过可以聊聊。"
    : "可以先认识一下" + person.name + "。";
  const own = "TA 自己写的是「" + person.quote + "」。";
  return start + (person.why ?? own);
}

function focused(facts: ChartFact[], question: string) {
  const asked = question.normalize("NFKC").toLowerCase();
  const hits = facts.filter(({ skill }) => asked.includes(skill.normalize("NFKC").toLowerCase()));
  return hits.length ? hits : facts;
}

function describe(data: ChartFacts, question: string) {
  const rows = focused(data.facts, question);
  // 问的是某一项有几个人，图上却没有这一项时，不拿别的项来答。
  if (!rows.length || (rows === data.facts && skillCountQuestion(question))) return nothing;
  if (data.kind === "event") {
    const top = [...rows].sort((a, b) => b.count - a.count).slice(0, 3);
    return (
      "这场有" + top.map(({ skill, count }) => " " + count + " 人写了" + skill).join("，") + "。"
    );
  }
  const owners = [...new Set(rows.map((row) => row.who))];
  return owners
    .map((who) => {
      const items = rows.filter((row) => row.who === who).slice(0, 2);
      const quotes = [...new Set(items.map((row) => row.quotes[0]?.quote).filter(Boolean))];
      return (
        who +
        (who === "TA" ? " " : "") +
        "自己写的是" +
        quotes.map((q) => "「" + q + "」").join("和")
      );
    })
    .join("。")
    .concat("。");
}

export function fallback(data: Evidence, question = "") {
  return data.kind === "people" ? introduce(data) : describe(data, question);
}

/** 找到人或出了图之后的回复。合格的原样发，不改写语气。 */
export async function checkedAnswer(
  reviewer: Reviewer | undefined,
  data: Evidence,
  text: string,
  question = "",
) {
  const answer = await reviewed(reviewer, { question, text: text.trim(), data });
  return answer ?? fallback(data, question);
}

export async function chartReply(
  reviewer: Reviewer | undefined,
  data: ChartFacts,
  text: string,
  question = "",
) {
  const answer = await checkedAnswer(reviewer, data, text, question);
  return { text: answer, passage: referencePassage(data, answer) };
}

/** 调用者已确认图表数据和当时完全一样，这里只还原文字。 */
export function restoreReply(data: ChartFacts, passage: Passage) {
  const text = expandPassage(data, passage);
  return permitted(text);
}
