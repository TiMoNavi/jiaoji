import type { ChartFacts } from "./evidence";

type Field = "skill" | "count" | "practice" | "statement";
type Source = { row: number; field: Field } | { row: number; quotation: number };
export type Passage = (string | Source)[];

export function literals(values: string[]) {
  const terms = [...new Set(values)].filter(Boolean).sort((a, b) => b.length - a.length);
  return new RegExp(
    terms.map((word) => word.replace(/[.*+?^$()|[\]{}\\]/gu, "\\$&")).join("|") || "(?!)",
    "gu",
  );
}

function sources(data: ChartFacts) {
  const entries = new Map<string, Source>();
  for (const [row, fact] of data.facts.entries()) {
    for (const field of ["skill", "count", "practice", "statement"] as const) {
      const value = fact[field];
      if (value !== undefined) entries.set(String(value), { row, field });
    }
    for (const [quotation, item] of fact.quotes.entries()) {
      entries.set(item.quote, { row, quotation });
    }
  }
  return entries;
}

// 只存衔接文字和当前依据的字段引用。回放时先重新读图、确认授权和整份资料，再按字段还原及核对。
export function referencePassage(data: ChartFacts, text: string) {
  const entries = sources(data);
  const passage: Passage = [];
  let cursor = 0;
  for (const token of text.matchAll(literals([...entries.keys()]))) {
    if (token.index > cursor) passage.push(text.slice(cursor, token.index));
    passage.push(entries.get(token[0])!);
    cursor = token.index + token[0].length;
  }
  if (cursor < text.length) passage.push(text.slice(cursor));
  return passage;
}

export function expandPassage(data: ChartFacts, passage: Passage) {
  if (!Array.isArray(passage) || !passage.length || passage.length > 600) return;
  let text = "";
  for (const part of passage) {
    if (typeof part === "string") text += part;
    else {
      const fact = data.facts[part.row];
      const value = "field" in part ? fact?.[part.field] : fact?.quotes[part.quotation]?.quote;
      if (typeof value !== "string" && typeof value !== "number") return;
      text += value;
    }
    if (text.length > 1000) return;
  }
  return text;
}
