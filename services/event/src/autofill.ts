import {
  creationGroups,
  EventAutofill,
  joinOptions,
  JoinPolicy,
  type StartingTemplate,
} from "@jiaoji/schema";
import { AppError, draftReference, maskDraftContacts, privateStatement } from "@jiaoji/server";

/**
 * 听懂那句话由模型负责，规则写在 skills/jiaoji-event-intake。
 * 这里只准备日历和选项，并核对格式和范围。不要在这里用句式识别时间、地点或人数。
 */
const DAY = 86_400_000;
const BEIJING = 8 * 3_600_000;
const week = "日一二三四五六";
const isoDay = (time: number) => new Date(time + BEIJING).toISOString().slice(0, 10);

const weekday = (time: number) => new Date(time + BEIJING).getUTCDay();

/** 一周从周一算起。把“下周三”是哪天直接写在日历上，不让模型心算。 */
function named(time: number, today = time) {
  const monday = (at: number) => Math.floor((at + BEIJING) / DAY) - ((weekday(at) + 6) % 7);
  const weeks = (monday(time) - monday(today)) / 7;
  const near = ["本周", "下周", "下下周"][weeks];
  return isoDay(time) + " " + (near ?? "周") + week[weekday(time)]!;
}

/** 联系方式和私密材料不送给模型。其余的话原样保留，口语里的条件和否定都有用。 */
export function modelIdea(idea: string) {
  if (privateStatement(idea))
    throw new AppError("upstream_failed", "请去掉私密材料后重试或直接自己填");
  const clean = maskDraftContacts(idea).trim();
  if (clean.length > 500 || clean.replace(/\[[^\]]*\]|[^\p{L}\p{N}]/gu, "").length < 2)
    throw new AppError("validation_failed", "请去掉联系方式，再说说想办的活动或直接填写");
  return clean;
}

export function intakePrompt(idea: string, now: Date) {
  const today = now.getTime();
  return {
    idea,
    today: named(today),
    calendar: Array.from({ length: 35 }, (_, index) => named(today + index * DAY, today)),
    types: creationGroups().flatMap(({ card, templates }) =>
      templates.map((template: StartingTemplate) => ({
        id: template.id,
        label: templates.length > 1 ? card.label + " · " + template.name : card.label,
        hint: card.hint,
      })),
    ),
    who: JoinPolicy.options.map((id) => ({ id, label: joinOptions[id].label })),
  };
}

type Raw = Record<string, unknown>;
const words = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const clock = (value: unknown) =>
  /^([01]\d|2[0-3]):[0-5]\d$/u.test(words(value)) ? words(value) : "";

function calendarDay(value: unknown, now: Date) {
  const day = words(value);
  const time = Date.parse(day + "T00:00:00+08:00");
  if (!/^\d{4}-\d\d-\d\d$/u.test(day) || Number.isNaN(time) || isoDay(time) !== day) return "";
  // 过去的日期和两年以后的多半是算错了，留给本人填。
  return day >= isoDay(now.getTime()) && time < now.getTime() + 730 * DAY ? day : "";
}

function schedule(raw: Raw, now: Date): Partial<EventAutofill> {
  const day = calendarDay(raw.date, now);
  if (!day) return {};
  const from = clock(raw.from);
  if (!from) return { day };
  const at = (date: string, time: string) => date + "T" + time + ":00+08:00";
  const starts_at = at(day, from);
  const until = clock(raw.until);
  const ends_at = until && at(calendarDay(raw.until_date, now) || day, until);
  const valid = ends_at && Date.parse(ends_at) > Date.parse(starts_at);
  return { day, starts_at, ...(valid ? { ends_at } : {}) };
}

/** 逐项核对。有一项不合格只丢掉那一项，其余照填。 */
export function eventFill(reply: unknown, now: Date): EventAutofill {
  const raw = (reply && typeof reply === "object" && !Array.isArray(reply) ? reply : {}) as Raw;
  const time = schedule(raw, now);
  const rough = Array.isArray(raw.rough) ? raw.rough : [];
  const capacity = Number(raw.capacity);
  const candidates: Raw = {
    ...time,
    title: words(raw.title),
    location: words(raw.place),
    description: words(raw.description),
    capacity: capacity > 0 ? capacity : undefined,
    template_id: words(raw.type) || undefined,
    join_policy: words(raw.who) || undefined,
  };
  const result: Raw = {};
  for (const [key, value] of Object.entries(candidates)) {
    if (value === undefined || value === "") continue;
    const text = key === "title" || key === "location" || key === "description";
    if (text && !draftReference(String(value))) continue;
    const known = EventAutofill.safeParse({ [key]: value });
    if (known.success) Object.assign(result, known.data);
  }
  const estimated = [
    ...(rough.includes("time") && result.starts_at ? ["time"] : []),
    ...(rough.includes("capacity") && result.capacity ? ["capacity"] : []),
  ];
  return EventAutofill.parse({ ...result, ...(estimated.length ? { rough: estimated } : {}) });
}
