import { SavePhaseSchedule, type PhaseSchedule, type EventInfo } from "@jiaoji/schema";

type Boundary = "starts_at" | "until";
type Period = SavePhaseSchedule["phases"][number];
type PeriodInput = { label: string; headline: string; starts_at: string; until: string };
type Dates = Pick<EventInfo, "starts_at" | "ends_at">;

function localTime(iso: string, zone: string) {
  const instant = new Date(iso);
  const display = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const fields = Object.fromEntries(
    display.formatToParts(instant).map((part) => [part.type, part.value]),
  );
  const date = fields.year + "-" + fields.month + "-" + fields.day;
  return (
    date +
    "T" +
    fields.hour +
    ":" +
    fields.minute +
    ":" +
    fields.second +
    "." +
    isoMilliseconds(instant)
  );
}

function isoMilliseconds(instant: Date) {
  return String(instant.getUTCMilliseconds()).padStart(3, "0");
}

export function timeField(iso: string | undefined, zone: string) {
  return iso ? localTime(iso, zone).slice(0, 16) : "";
}

/** 浏览器可能与会场不在同一时区。未改的边界保留原有秒数，默认均分可能精确到毫秒。 */
export function timeInstant(text: string, zone: string, original?: string) {
  if (!text) throw new Error("请补齐每一段的开始和结束时间。");
  if (original && text === timeField(original, zone)) return original;
  const target = Date.parse(text + "Z");
  let current = target;
  for (let attempt = 0; attempt < 3 && Number.isFinite(current); attempt++) {
    const iso = new Date(current).toISOString();
    const offset = target - Date.parse(localTime(iso, zone) + "Z");
    if (!offset) return iso;
    current += offset;
  }
  throw new Error("这个时间在活动时区不存在，请换个时间。");
}

export function editable(plan: PhaseSchedule) {
  const source = plan.legacy ? plan.upgrade_preview : plan.phases;
  const phases = SavePhaseSchedule.shape.phases.safeParse(source);
  return phases.success ? phases.data : undefined;
}

export function initialFields(periods: Period[], zone: string): PeriodInput[] {
  return periods.map((p) => ({
    label: p.label,
    headline: p.guide.headline,
    starts_at: timeField(p.starts_at, zone),
    until: timeField(p.until, zone),
  }));
}

function updatePeriod(original: Period, index: number, input: PeriodInput, zone: string) {
  const changed = {
    ...original,
    label: input.label.trim(),
    guide: { ...original.guide, headline: input.headline.trim() },
  };
  const boundaries: Boundary[] = ["starts_at", "until"];
  for (const key of boundaries) {
    if (index < 1 || index > 3 || (key === "starts_at" && index === 1)) continue;
    changed[key] = timeInstant(input[key], zone, original[key]);
  }
  return changed;
}

/** 换时区只换显示，不挪动开场、结束和手工填写过的边界。 */
export function inTimeZone(base: PhaseSchedule, fields: PeriodInput[], zone: string) {
  const source = editable(base);
  if (!source) throw new Error("请先核对五个时段。");
  return fields.map((field, index) => {
    const original = source[index];
    const convert = (key: Boundary) => {
      if (!field[key]) return "";
      return timeField(timeInstant(field[key], base.time_zone, original[key]), zone);
    };
    return { ...field, starts_at: convert("starts_at"), until: convert("until") };
  });
}

function checkTimes(periods: Period[], dates: Dates) {
  if (!dates.starts_at || !dates.ends_at) throw new Error("请先在活动资料里填写开场和结束时间。");
  const start = Date.parse(dates.starts_at);
  const ending = Date.parse(dates.ends_at);
  if (
    Date.parse(periods[0].until!) !== start ||
    Date.parse(periods[1].starts_at!) !== start ||
    Date.parse(periods[4].starts_at!) !== ending
  ) {
    throw new Error("活动起止时间已变，请先重新读取时段。");
  }
  let cursor = start;
  for (const period of periods.slice(1, 4)) {
    const from = Date.parse(period.starts_at!);
    const to = Date.parse(period.until!);
    if (!(cursor <= from && from < to && to <= ending)) {
      throw new Error("请检查“" + period.label + "”的起止时间，不能重叠、倒序或超过活动结束时间。");
    }
    cursor = to;
  }
}

export function scheduleChange(
  plan: PhaseSchedule,
  fields: PeriodInput[],
  dates: Dates,
  confirmed: boolean,
): SavePhaseSchedule {
  const before = editable(plan);
  if (!before || fields.length !== 5) throw new Error("没有可编辑的五段时间线，请重新读取。");
  if (plan.legacy && !confirmed) throw new Error("请先核对升级后的五段安排并勾选确认。");
  const phases = before.map((p, i) => updatePeriod(p, i, fields[i], plan.time_zone));
  checkTimes(phases, dates);
  const parsed = SavePhaseSchedule.safeParse({
    revision: plan.revision,
    template_id: plan.template_id,
    time_zone: plan.time_zone,
    phases,
    ...(plan.legacy ? { confirm_upgrade: true } : {}),
  });
  if (!parsed.success) throw new Error("请填写每段的名称和主线，名称最多 20 字，主线最多 40 字。");
  return parsed.data;
}
