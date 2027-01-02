import {
  EMPTY_EVENT_INFO,
  creationCard,
  creationGroups,
  eventTemplate,
  type EventInfo,
  type EventTemplateId,
  type EventAutofill,
  type JoinPolicy,
  type StartingTemplate,
} from "@jiaoji/schema";
import { describeTime, fromInputTime, toInputTime } from "@jiaoji/web-kit/event/format";
import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { parseInvitees } from "./roster";

export const questionChoices = [
  { id: "reason", label: "为什么想来" },
  { id: "skills", label: "会什么" },
  { id: "teammates", label: "有没有队伍" },
  { id: "organization", label: "单位或学校" },
];
export const entryLabels = { individual: "个人", team: "组队", either: "个人或组队都行" };
export type Step = 1 | 2 | 3;
export type Form = {
  step: Step;
  request: string;
  template: EventTemplateId | null;
  join: JoinPolicy | null;
  joinChosen: boolean;
  idea: string;
  assisted: boolean;
  /** AI 按大概的说法填的项，提醒本人看一眼 */
  rough?: ("time" | "capacity")[];
  title: string;
  mode: "blank" | "fixed" | "pending" | "manual";
  date: string;
  through: string;
  from: string;
  until: string;
  location: string;
  capacity: string;
  wait: boolean;
  entry: keyof typeof entryLabels;
  description: string;
  questions: string[];
  roster: string;
  informed: boolean;
};
export type Edit = (next: Partial<Form>) => void;
export type Fields = { form: Form; edit: Edit };
export type Field =
  | "title"
  | "time"
  | "location"
  | "join"
  | "capacity"
  | "description"
  | "entry"
  | "roster"
  | "questions"
  | "variant";

export function blank(): Form {
  return {
    step: 1,
    request: newRequestId(),
    template: null,
    join: null,
    joinChosen: false,
    idea: "",
    assisted: false,
    title: "",
    mode: "blank",
    date: "",
    through: "",
    from: "",
    until: "",
    location: "",
    capacity: "",
    wait: true,
    entry: "either",
    description: "",
    questions: [],
    roster: "",
    informed: false,
  };
}

export function separateDraft(form: Form): Form {
  return { ...form, request: newRequestId(), informed: false };
}

export const groups = creationGroups();
export function selected(form: Form) {
  return form.template ? eventTemplate(form.template) : undefined;
}
export function templateGroup(form: Form) {
  return groups.find((group) => group.templates.some((template) => template.id === form.template));
}
function chosenJoin(form?: Form) {
  if (!form?.join) return null;
  // 兼容早期草稿：没有标记时，也要保留先选的或与当时默认值不同的选项。
  return form.joinChosen || form.join !== selected(form)?.setup.join ? form.join : null;
}
export function pickTemplate(template: StartingTemplate, previous?: Form) {
  const chosen = chosenJoin(previous);
  return { template: template.id, join: chosen ?? template.setup.join, joinChosen: !!chosen };
}

/** 只用服务端核对过的 fill，不把旧建议里的范例和默认时间填进活动。 */
export function applyFill(form: Form, fill: EventAutofill): Form {
  const choice = fill.template_id ? pickTemplate(eventTemplate(fill.template_id), form) : undefined;
  const next = { ...form, ...choice, assisted: true, rough: fill.rough };
  if (fill.join_policy && !chosenJoin(form)) {
    next.join = fill.join_policy;
    next.joinChosen = true;
  }
  if (next.join !== form.join || next.template !== form.template) next.informed = false;
  if (fill.title) next.title = fill.title;
  if (fill.description) next.description = fill.description;
  if (fill.location) next.location = fill.location;
  if (fill.capacity) next.capacity = String(fill.capacity);
  if (fill.day && !fill.starts_at) {
    Object.assign(next, { mode: "fixed", date: fill.day, through: "", from: "", until: "" });
  } else if (fill.starts_at || fill.ends_at) {
    const start = toInputTime(fill.starts_at ?? null);
    const end = toInputTime(fill.ends_at ?? null);
    next.mode = "fixed";
    next.date = start.slice(0, 10);
    next.from = start.slice(11);
    next.through = end.slice(0, 10);
    next.until = end.slice(11);
  }
  if (next.template && next.join) next.step = 2;
  return next;
}

export function eventInfo(form: Form): EventInfo {
  const fixed = form.mode === "fixed";
  const selectedTemplate = selected(form);
  const competition = selectedTemplate && creationCard(selectedTemplate).competition;
  const capacity = form.capacity.trim() ? Number(form.capacity) : null;
  return {
    ...EMPTY_EVENT_INFO,
    title: form.title.trim(),
    description: form.description.trim(),
    location: form.location.trim(),
    capacity,
    ...(capacity ? { waitlist_enabled: form.wait } : {}),
    ...(competition ? { competition_entry: form.entry } : {}),
    untimed: form.mode === "manual",
    time_pending: form.mode === "pending",
    starts_at: fixed && form.date && form.from ? fromInputTime(form.date + "T" + form.from) : null,
    ends_at:
      fixed && (form.through || form.date) && form.until
        ? fromInputTime((form.through || form.date) + "T" + form.until)
        : null,
  };
}

export function timeText(info: EventInfo) {
  if (info.time_pending) return "时间待定";
  if (info.untimed) return "由主办方手动推进";
  if (!info.starts_at || !info.ends_at || !(Date.parse(info.ends_at) > Date.parse(info.starts_at)))
    return "";
  const { date, year, hours } = describeTime(info.starts_at, info.ends_at);
  return [date, year.includes("至") ? "" : year.split(" · ")[1], hours.replace(" – ", "–")]
    .filter(Boolean)
    .join(" ");
}

export function weekendDates(now = new Date()) {
  const today = new Date(now.getTime() + 8 * 3600 * 1000);
  const saturday = (6 - today.getUTCDay() + 7) % 7;
  return [saturday, saturday + 1].map((offset, index) => {
    const date = new Date(today.getTime() + offset * 86400000);
    const following = offset + ((today.getUTCDay() + 6) % 7) >= 7;
    return {
      label: (following ? "下周" : "本周") + (index ? "日" : "六"),
      date: date.toISOString().slice(0, 10),
    };
  });
}

export function missing(form: Form) {
  const info = eventInfo(form);
  const gaps: { field: Field; title: string }[] = [];
  if (!info.title) gaps.push({ field: "title", title: "名称" });
  if (!timeText(info)) gaps.push({ field: "time", title: "时间" });
  if (!info.location) gaps.push({ field: "location", title: "地点" });
  if (
    info.capacity !== null &&
    (!/^\d+$/.test(form.capacity) || !(info.capacity > 0 && info.capacity <= 5000))
  )
    gaps.push({ field: "capacity", title: "人数" });
  if (form.join === "roster" && (parseInvitees(form.roster).error || !form.informed))
    gaps.push({ field: "roster", title: "名单" });
  return gaps;
}

export function publishLabel(form: Form) {
  const gaps = missing(form);
  if (!gaps.length) return "发布";
  if (gaps.length > 1) return "还差" + gaps.map((gap) => gap.title).join("、");
  if (gaps[0].field === "roster" && form.roster.trim()) return "核对名单就能发布";
  if (gaps[0].field === "capacity") return "改好人数就能发布";
  return "补上" + gaps[0].title + "就能发布";
}
