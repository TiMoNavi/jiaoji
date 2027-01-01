import { hasContactValue } from "@jiaoji/server";
import type { ChartFact, Evidence } from "./evidence";

/**
 * 程序只拦能准确判断的事：联系方式、内部编号、改动过的引文、对不上的人数。
 * 怎么说由提示词管，意思对不对由 reviewer 管。不要在这里加“允许用词”或“禁止用词”的词表。
 */
// 短的多半是按钮名或作品名。够长、像一句话的才当作引文核对。
const quotation = /「([^「」\n]{8,})」/gu;
const amount = /(第\s*)?(\d+|[二两三四五六七八九十]+)\s*(人|位|名|条)/gu;
const internal = /[\da-f]{8}-[\da-f]{4}-|\b(?:run_id|person_id|match\.|ui\.|activity\.)/iu;
const LIMIT = 600;

function sources(data: Evidence | undefined) {
  if (data?.kind === "people") return data.facts.flatMap((item) => [item.quote, item.why ?? ""]);
  return data?.facts.flatMap((item) => item.quotes.map(({ quote }) => quote)) ?? [];
}

function digits(token: string) {
  if (/^\d+$/u.test(token)) return Number(token);
  const units = "零一二三四五六七八九";
  const [tens = "", ones = ""] = token.replaceAll("两", "二").split("十");
  if (!token.includes("十")) return units.indexOf(tens);
  return 10 * (tens ? units.indexOf(tens) : 1) + (ones ? units.indexOf(ones) : 0);
}

function wrongCount(facts: ChartFact[], text: string, question: string) {
  const known = new Set(
    facts.flatMap(({ count, practice, statement }) => [
      count,
      practice ?? count,
      statement ?? count,
    ]),
  );
  // 图里有几位、几项由页面展示，不算在统计数字里。用户自己说过的数字可以复述。
  return [...text.matchAll(amount)].some(
    ([token, ordinal, value]) =>
      !ordinal && !known.has(digits(value!)) && digits(value!) > 2 && !question.includes(token),
  );
}

/** 返回给核对助手看的问题说明。没有问题返回 undefined。 */
export function problemIn(text: string, data?: Evidence, question = "") {
  if (!text.trim()) return "回复是空的，请直接回答用户的问题";
  if (Array.from(text).length > LIMIT) return "回复太长，请留下最有用的部分";
  if (hasContactValue(text) || internal.test(text))
    return "不能出现联系方式、网址、内部编号或工具名";
  const known = [...sources(data), question];
  if (
    data &&
    [...text.matchAll(quotation)].some(([, quote]) => !known.some((line) => line.includes(quote!)))
  )
    return "「」里的话和原话不一致，请改成转述，或者照抄原话";
  if (data && data.kind !== "people" && wrongCount(data.facts, text, question))
    return "人数或条数和 facts 对不上，请按 facts 里的数字改";
}
