import {
  EventEdit,
  blockDefinition,
  creationCard,
  eventTemplate,
  joinOptions,
  waitlistEnabled,
  type ActivityPresetStatus,
  type EventInfo,
  type OwnedEvent,
} from "@jiaoji/schema";
import { describeTime, fromInputTime, toInputTime } from "@jiaoji/web-kit/event/format";
import { toEdit, toFormState } from "../form-state";
import { changedFields } from "../create-event/builder";
import { eventStage } from "./overview-model";
import { invitationStatus } from "../invitation-state";

export const fieldLabels = {
  title: "名称",
  time: "时间",
  location: "地点",
  description: "介绍",
  join_policy: "谁能来",
  capacity: "人数",
  registration_paused: "报名",
  join_deadline: "报名截止",
  subtitle: "副标题",
  keywords: "关键词",
  organizer_name: "主办方",
  fee: "费用说明",
  audience: "面向人群",
  highlights: "活动亮点",
  agenda: "活动安排",
  notes: "参与须知",
};
export type Field = keyof typeof fieldLabels;
export function fieldOf(anchor: string) {
  const field = anchor.replace(/^change-/, "");
  return Object.hasOwn(fieldLabels, field) ? (field as Field) : undefined;
}
export function competitionField(event: OwnedEvent) {
  return (
    !!event.info.competition_entry ||
    !!creationCard(eventTemplate(event.template_id ?? event.kind)).competition
  );
}
export function competitionLink(setup?: ActivityPresetStatus) {
  const boards = setup?.activities.filter(({ kind }) =>
    blockDefinition(kind).provides.includes("entries"),
  );
  return boards?.length === 1 ? "#event-activity-" + boards[0]!.id : "#event-activities";
}
export function scheduleText(info: EventInfo) {
  if (info.untimed) return "不设时间，手动推进";
  if (info.time_pending) return "时间待定";
  if (!info.starts_at) return "还没填";
  const { date, hours } = describeTime(info.starts_at, info.ends_at);
  return date + " " + hours;
}

function capacityText({ info, join_policy }: OwnedEvent) {
  const roster = join_policy === "roster";
  if (info.capacity === null) return roster ? "名单和普通报名均不限人数" : "不限";
  const seats = info.capacity + " 人";
  const queue = waitlistEnabled(info);
  if (roster) return "名单不限。普通报名限 " + seats + (queue ? "，可候补" : "，不候补");
  return "最多 " + seats + (queue ? "，满了排候补" : "，不排候补");
}

export function settingValue(name: Field, event: OwnedEvent) {
  const { info } = event;
  switch (name) {
    case "time":
      return scheduleText(info);
    case "capacity":
      return capacityText(event);
    case "join_policy":
      return joinOptions[event.join_policy].label;
    case "registration_paused": {
      const { registration, ended } = invitationStatus(event);
      const text = { closed: "已截止", paused: "已暂停", open: "正在开放" }[registration];
      if (event.join_policy !== "roster" || ended || event.status !== "published") return text;
      return registration === "open"
        ? joinOptions.roster.label
        : "普通报名" + text + "，名单仍可核对";
    }
    case "join_deadline":
      return toInputTime(event.join_deadline).replace("T", " ") || "不设截止";
    case "audience":
      return event.audience || "没写";
    case "highlights":
    case "agenda":
    case "notes":
      return info[name].length ? info[name].length + " 条" : "没写";
    case "keywords":
      return info.keywords.join("、") || "没写";
    default:
      return info[name] || "没写";
  }
}

export function editFields(event: OwnedEvent) {
  const { info } = event;
  return {
    ...toFormState(event),
    time_pending: !!info.time_pending,
    registration_paused: event.registration_paused,
    join_deadline: toInputTime(event.join_deadline),
    waitlist_enabled: info.capacity === null || waitlistEnabled(info),
  };
}
export type EditState = ReturnType<typeof editFields>;

function timeValue(text: string, original: string | null) {
  return text === toInputTime(original) ? original : fromInputTime(text);
}
export function fieldEdit(name: Field, form: EditState, event: OwnedEvent): EventEdit {
  if (name === "time") {
    const { untimed, time_pending } = form;
    return {
      untimed,
      time_pending,
      starts_at: untimed || time_pending ? null : timeValue(form.starts, event.info.starts_at),
      ends_at: untimed || time_pending ? null : timeValue(form.ends, event.info.ends_at),
    };
  }
  if (name === "join_deadline")
    return { join_deadline: timeValue(form.join_deadline, event.join_deadline) };
  if (name === "registration_paused") return { registration_paused: form.registration_paused };
  const edit = toEdit(form);
  if (name === "capacity")
    return {
      capacity: edit.capacity,
      waitlist_enabled: edit.capacity !== null && form.waitlist_enabled,
    };
  return { [name]: edit[name] };
}
const errors: Partial<Record<Field, string>> = {
  capacity: "请填 1 到 5000 的整数，或留空表示不限。",
  keywords: "最多 4 个关键词，每个不超过 10 个字。",
  highlights: "每条亮点都要写标题，最多 4 条。",
  agenda: "请补齐每条安排的时间和内容。",
  notes: "最多 8 条须知，每条不超过 120 个字。",
};
function invalidTime(edit: EventEdit) {
  const { starts_at, ends_at, untimed, time_pending } = edit;
  if (untimed || time_pending) return "";
  if (!starts_at || !ends_at) return "请填写起止时间，或选时间待定。";
  if (Date.parse(starts_at) >= Date.parse(ends_at)) return "结束时间要晚于开始时间。";
  return "";
}

export function checkEdit(name: Field, form: EditState, event: OwnedEvent, latest: OwnedEvent) {
  const edit = fieldEdit(name, form, event);
  const previous = fieldEdit(name, editFields(event), event);
  const current = fieldEdit(name, editFields(latest), latest);
  let issue = "";
  if (Object.keys(changedFields(previous, current)).length)
    issue = "这一项刚有更新。请关闭后按最新内容修改。";
  else if (!EventEdit.safeParse(edit).success)
    issue = errors[name] ?? "请检查" + fieldLabels[name] + "。";
  else if (name === "time") issue = invalidTime(edit);
  else if ((name === "title" || name === "location") && !edit[name])
    issue = "请补上" + fieldLabels[name] + "。";
  const changed = !!Object.keys(changedFields(previous, edit)).length;
  return { edit, issue, changed };
}

function enrollmentPreview(event: OwnedEvent, edit: EventEdit, now: number) {
  const policy = edit.join_policy ?? event.join_policy;
  if (event.status !== "published" || policy === "roster") return;
  const info = { ...event.info, ...edit };
  const before = eventStage(event, now);
  const after = eventStage({ ...event, info }, now);
  if (before === "已结束" || after === "已结束") return;
  const opened = policy === "open" && event.join_policy !== "open";
  const raised =
    event.info.capacity !== null && (info.capacity === null || info.capacity > event.info.capacity);
  const postponed = before === "进行中" && after === "未开始";
  if (!opened && !raised && !postponed) return;

  // 服务端先递补原队列，再处理开放报名后的旧申请。关闭新候补不会清空原队列。
  const free = info.capacity === null ? Infinity : Math.max(0, info.capacity - event.member_count);
  const promoted = after === "未开始" ? Math.min(event.waitlisted_count ?? 0, free) : 0;
  const pending = policy === "open" ? event.pending_count : 0;
  const admitted = Math.min(free, promoted + pending);
  // 原申请转入候补也会收到结果。答题资格和撤销期只能在保存时核实，所以只报上限。
  const queue = waitlistEnabled(info);
  const notified = queue ? promoted + pending : admitted;
  const later = postponed && !!info.starts_at;
  return { promoted, pending, admitted, queue, notified, later };
}

export function expectedPromotions(event: OwnedEvent, edit: EventEdit, now: number) {
  return enrollmentPreview(event, edit, now)?.promoted ?? 0;
}

function admissionNotice(plan: ReturnType<typeof enrollmentPreview>) {
  if (!plan) return "";
  const { promoted, pending, admitted, queue } = plan;
  const timing = plan.later ? "若保存时还没到新的开场时间，" : "";
  const priority = promoted ? timing + "原候补按顺序优先递补，最多 " + promoted + " 人。" : "";
  if (!pending) return promoted ? priority + "递补成功的人会单独收到通知。" : "";
  const applications = "按申请顺序核验 " + pending + " 份待审核申请。";
  const seats = admitted ? "合计最多新增 " + admitted + " 位参加者。" : "目前没有空位。";
  const overflow = queue ? "满额后转入候补的人也会收到通知。" : "满额后其余申请仍待审核。";
  return priority + applications + seats + (admitted < promoted + pending ? overflow : "");
}

export function fieldNotice(name: Field, event: OwnedEvent, edit: EventEdit, now: number) {
  if (event.status !== "published") return;
  const change = name === "time" || name === "location";
  const plan = enrollmentPreview(event, edit, now);
  const admissions = admissionNotice(plan);
  if (!change && !admissions) return;
  const members = change ? event.member_count : 0;
  const original = change
    ? members
      ? "保存后将通知 " + members + " 位已报名的人。"
      : "当前已报名 0 人。"
    : "";
  const extra = plan?.notified ?? 0;
  const total = members + extra;
  if (!total) return { note: original + admissions + "本次不发通知。", button: "保存" };
  const scope = extra && (members || plan?.pending) ? "合计最多通知 " + total + " 人。" : "";
  return {
    note: original + admissions + scope + "仅发站内通知，不发短信或微信。",
    button: (extra ? "保存并通知最多 " : "保存并通知 ") + total + " 人",
  };
}
