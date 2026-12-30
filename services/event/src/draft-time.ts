import type { EventAutofill } from "@jiaoji/schema";
import { confirmedStatement } from "@jiaoji/server";

const calendar =
  /^(\d{4})(?:年(\d{1,2})月(\d{1,2})日|([/-])(\d{1,2})\4(\d{1,2})(?=[T\s]))\s*T?\s*/u;
const time = /^(上午|下午|晚上)?\s*(\d{1,2})(?::(\d{2})(?::00)?|[时点](?:(半)|(\d{1,2})分?)?)$/u;
const two = (number: number) => String(number).padStart(2, "0");

export const weekday = /^周[一二三四五六日末](?:上午|下午|晚上)?$/u;

export function timeExpression(line: string) {
  const value = line.normalize("NFKC");
  return (
    time.test(value) ||
    /周[一二三四五六日末]|上午|下午|晚上|\d{4}(?:年|[-/])|\d月\d|时间/u.test(value)
  );
}

function readDay(text: string) {
  const parts = calendar.exec(text);
  if (!parts) return;
  const month = Number(parts[2] ?? parts[5]);
  const date = Number(parts[3] ?? parts[6]);
  const day = parts[1] + "-" + two(month) + "-" + two(date);
  const instant = Date.parse(day + "T00:00:00Z");
  if (!Number.isFinite(instant) || !new Date(instant).toISOString().startsWith(day)) return;
  return { day, rest: text.slice(parts[0].length) };
}

function readTime(text: string, previous?: { day: string; period?: string }) {
  const explicit = readDay(text);
  const day = explicit?.day ?? previous?.day;
  const parts = time.exec(explicit?.rest ?? text);
  if (!day || !parts) return;
  let hour = Number(parts[2]);
  const minute = parts[4] ? 30 : Number(parts[3] ?? parts[5] ?? 0);
  const inherit = !explicit && hour < 12 && !(parts[3] && parts[2]!.length === 2);
  const period = parts[1] ?? (inherit ? previous?.period : undefined);
  // 带上下午的 12 点可能指中午或午夜，只有明确的 24 小时写法才能确定是哪一天。
  if (hour > 23 || minute > 59 || (period && (hour === 0 || hour >= 12))) return;
  if (period && period !== "上午" && hour < 12) hour += 12;
  return { day, period, value: day + "T" + two(hour) + ":" + two(minute) + ":00+08:00" };
}

/** 日期内部的连接号不作范围分隔符。同一段内可共用明确日期，不自动顺延到次日。 */
function interval(raw: string) {
  const text = raw.normalize("NFKC").trim();
  const label = /^(?:活动时间|开始时间|结束时间|时间)\s*:?\s*/u.exec(text)?.[0] ?? "";
  const body = text.slice(label.length);
  const first = readDay(body);
  if (!first) return;
  const separator = /[至到~—–-]/u.exec(first.rest);
  if (!separator) {
    const item = readTime(body);
    if (!item) return;
    return label.startsWith("结束") ? { ends_at: item.value } : { starts_at: item.value };
  }
  if (label.startsWith("结束")) return;
  const index = body.length - first.rest.length + separator.index;
  const start = readTime(body.slice(0, index).trim());
  if (!start) return;
  const end = readTime(body.slice(index + 1).trim(), start);
  if (!end) return;
  return { starts_at: start.value, ends_at: end.value };
}

export function statedTime(source: string, clauses: string[]): EventAutofill {
  const parts = clauses.filter((line) => /\d{4}(?:年|[-/])|\d月\d|时间/u.test(line));
  const parsed = parts.map((line) => confirmedStatement(source, line) && interval(line));
  if (parsed.some((entry) => !entry)) return {};
  const starts = new Set(
    parsed.flatMap((item) => (item && item.starts_at ? [item.starts_at] : [])),
  );
  const ends = new Set(parsed.flatMap((item) => (item && item.ends_at ? [item.ends_at] : [])));
  if (starts.size !== 1 || ends.size > 1) return {};
  const [starts_at] = starts;
  const [ends_at] = ends;
  if (!starts_at || (ends_at && Date.parse(ends_at) <= Date.parse(starts_at))) return {};
  return ends_at ? { starts_at, ends_at } : { starts_at };
}

/** 完整的数字日期在号码压缩检查前换成中文分隔，保留原来的时间，不改变其他数字。 */
export function displayDate(line: string) {
  if (!interval(line)) return line;
  return line.replace(/(\d{4})([-/])(\d{1,2})\2(\d{1,2})[T\s]/gu, "$1年$3月$4日");
}
