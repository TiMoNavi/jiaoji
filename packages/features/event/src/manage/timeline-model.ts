import {
  PhaseLimits,
  SavePhaseSchedule,
  phaseAttributes,
  scheduleIssue,
  type PhaseSchedule,
  type EventInfo,
} from "@jiaoji/schema";
import { ApiFailure } from "@jiaoji/api-client";
import { newRequestId } from "@jiaoji/web-kit/lib/utils";

type Boundary = "starts_at" | "until";
export type Period = SavePhaseSchedule["phases"][number];
export type PeriodInput = Omit<Period, Boundary> & {
  headline: string;
  starts_at: string;
  until: string;
};
type Dates = Pick<EventInfo, "starts_at" | "ends_at" | "untimed">;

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
  if (!text) throw new Error("请检查填写的时间。");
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
    ...p,
    headline: p.guide.headline,
    starts_at: timeField(p.starts_at, zone),
    until: timeField(p.until, zone),
  }));
}

function withAttributes(plan: PhaseSchedule, phase: Period) {
  return { ...phase, ...phaseAttributes(plan.template_id, phase) };
}

export function editorFields(plan: PhaseSchedule) {
  const periods = editable(plan) ?? [];
  return initialFields(
    periods.map((p) => withAttributes(plan, p)),
    plan.time_zone,
  );
}

export function addedStep(position: number): PeriodInput {
  return {
    id: "step-" + newRequestId().replaceAll("-", "").slice(0, 24),
    label: "新步骤" + position,
    headline: "看看接下来的安排",
    goal: "认识同场的伙伴",
    starts_at: "",
    until: "",
    period: "live",
    layout: "workshop",
    guide: {
      headline: "看看接下来的安排",
      steps: [],
      button: { target: "info", label: "看活动介绍" },
      focus: [],
      via: "discover",
    },
  };
}

export function moveStep<T>(fields: T[], from: number, to: number) {
  if (from === to || from < 0 || to < 0 || from >= fields.length || to >= fields.length)
    return fields;
  const next = fields.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function deletionIssue(fields: PeriodInput[], id: string, current: string | null) {
  if (id === current) return "这一步正在进行，先进入别的步骤再删。";
  if (fields.length <= PhaseLimits.min) return "至少留一步。";
}

function updatePeriod(original: Period | undefined, input: PeriodInput, zone: string) {
  const { headline, starts_at, until, ...period } = input;
  return {
    ...period,
    guide: { ...period.guide, headline },
    ...(starts_at ? { starts_at: timeInstant(starts_at, zone, original?.starts_at) } : {}),
    ...(until ? { until: timeInstant(until, zone, original?.until) } : {}),
  };
}

/** 换时区只换显示。重排后按稳定编号找原边界，防止丢失秒数。 */
export function inTimeZone(base: PhaseSchedule, fields: PeriodInput[], zone: string) {
  const source = editable(base);
  if (!source) throw new Error("请先核对活动步骤。");
  return fields.map((field) => {
    const original = source.find((phase) => phase.id === field.id);
    const convert = (key: Boundary) => {
      if (!field[key]) return "";
      return timeField(timeInstant(field[key], base.time_zone, original?.[key]), zone);
    };
    return { ...field, starts_at: convert("starts_at"), until: convert("until") };
  });
}

export function scheduleChange(
  plan: PhaseSchedule,
  fields: PeriodInput[],
  dates: Dates,
  confirmed: boolean,
): SavePhaseSchedule {
  const before = editable(plan);
  if (!before) throw new Error("没有可编辑的步骤，请重新读取。");
  if (plan.legacy && !confirmed) throw new Error("请先核对升级后的安排并勾选确认。");
  if (plan.current_phase && !fields.some((item) => item.id === plan.current_phase))
    throw new Error("这一步正在进行，先进入别的步骤再删。");
  const phases = fields.map((field) =>
    updatePeriod(
      before.find((p) => p.id === field.id),
      field,
      plan.time_zone,
    ),
  );
  const issue = scheduleIssue(phases, plan.template_id, dates);
  if (issue) throw new Error(issue);
  const parsed = SavePhaseSchedule.safeParse({
    revision: plan.revision,
    template_id: plan.template_id,
    time_zone: plan.time_zone,
    phases,
    ...(plan.legacy ? { confirm_upgrade: true } : {}),
  });
  if (!parsed.success) {
    const index = parsed.error.issues[0]?.path[1];
    const step = typeof index === "number" ? "第" + (index + 1) + "步的" : "";
    throw new Error("请核对" + step + "名称、主线、找人目标和按钮文字，不能留空。");
  }
  return parsed.data;
}

function automatic(plan: PhaseSchedule, steps: Period[], now: number) {
  let active: string | null = null;
  for (const step of steps) {
    if (phaseAttributes(plan.template_id, step).period === "after") continue;
    if (step.starts_at && Date.parse(step.starts_at) > now) continue;
    if (step.starts_at || step.until || step === steps[0]) active = step.id;
  }
  return active;
}

/** 服务器时钟和参加者数量优先。旧版本、别的时段和已确认后的冲突仍按原错误提示。 */
export function confirmationFor(failure: unknown, plan: PhaseSchedule, input: SavePhaseSchedule) {
  if (!(failure instanceof ApiFailure) || failure.code !== "conflict" || input.confirm_current)
    return;
  if (plan.revision !== input.revision || failure.phaseImpact?.current_phase !== plan.current_phase)
    return;
  return failure.phaseImpact;
}

/** 有可能让参加者立即看到变化时，提交前显示人数并让主办方再确认一次。 */
export function affectsCurrent(plan: PhaseSchedule, input: SavePhaseSchedule, now = Date.now()) {
  if (!plan.current_phase) return false;
  if (input.time_zone !== plan.time_zone) return true;
  const before = editable(plan) ?? [];
  const index = before.findIndex((p) => p.id === plan.current_phase);
  const prior = before[index],
    next = input.phases[index];
  if (!prior || !next || next.id !== plan.current_phase) return true;
  const normalized = (phase: Period) =>
    JSON.stringify(SavePhaseSchedule.shape.phases.element.parse(withAttributes(plan, phase)));
  if (normalized(prior) !== normalized(next)) return true;
  return !plan.manual_phase && automatic(plan, before, now) !== automatic(plan, input.phases, now);
}

export function earlyStep(fields: PeriodInput[], position: number) {
  const current = fields[position];
  const from = current?.starts_at || current?.until;
  if (!from) return false;
  return fields.slice(0, position).some((step) => (step.until || step.starts_at) > from);
}
