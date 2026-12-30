import { blockDefinition, type ActivityView } from "@jiaoji/schema";

export type EventClock = {
  now: number;
  zone: string;
  startsAt?: string | null;
  draft: boolean;
  ended: boolean;
};

export function fieldValue(iso: string | null | undefined, zone: string) {
  if (!iso) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(iso));
  const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${fields.year}-${fields.month}-${fields.day}T${fields.hour}:${fields.minute}`;
}

export function stamp(iso: string, zone: string) {
  return fieldValue(iso, zone).slice(5).replace("T", " ");
}

/** datetime-local 不带偏移。对照前后两天的时差，拒绝夏令时跳过或重复的当地时刻。 */
export function isoValue(value: string, zone: string, previous?: string | null) {
  if (!value) return null;
  if (previous && fieldValue(previous, zone) === value) return previous;
  const utc = Date.parse(value + "Z");
  if (!Number.isFinite(utc)) throw new Error("请填写完整的日期和时间");
  const matches = new Set<string>();
  for (const sample of [utc - 86_400_000, utc, utc + 86_400_000]) {
    const local = fieldValue(new Date(sample).toISOString(), zone);
    const candidate = new Date(utc - (Date.parse(local + "Z") - sample)).toISOString();
    if (fieldValue(candidate, zone) === value) matches.add(candidate);
  }
  if (matches.size !== 1) throw new Error("活动时区在此时调整时钟，请换一个有效且不重复的时间");
  return [...matches][0]!;
}

export function boundaries(item: ActivityView) {
  const settings = blockDefinition(item.kind).settings;
  const start = settings.some((field) => field.key === "opens_at");
  const end = settings.some((field) => field.key === "closes_at");
  return {
    start,
    end,
    opening: "opens_at" in item.config ? item.config.opens_at : null,
    closing: "closes_at" in item.config ? item.config.closes_at : null,
  };
}

export function timeConfig(item: ActivityView, from: string, until: string, zone: string) {
  const { start, end, opening, closing } = boundaries(item);
  const opens_at = start ? isoValue(from, zone, opening) : null;
  const closes_at = end ? isoValue(until, zone, closing) : null;
  if (opens_at && closes_at && Date.parse(opens_at) >= Date.parse(closes_at)) {
    throw new Error("截止时间要晚于开放时间");
  }
  return {
    ...item.config,
    ...(start ? { opens_at } : {}),
    ...(end ? { closes_at } : {}),
  };
}
