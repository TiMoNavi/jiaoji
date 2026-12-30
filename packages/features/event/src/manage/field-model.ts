import {
  EventEdit,
  creationCard,
  eventTemplate,
  joinOptions,
  waitlistEnabled,
  type EventInfo,
  type OwnedEvent,
} from "@jiaoji/schema";
import { describeTime, fromInputTime, toInputTime } from "@jiaoji/web-kit/event/format";
import { toEdit, toFormState } from "../form-state";
import { changedFields } from "../create-event/builder";

export const fieldLabels = {
  title: "名称",
  time: "时间",
  location: "地点",
  description: "介绍",
  join_policy: "谁能来",
  capacity: "人数",
  registration_paused: "报名",
  join_deadline: "报名截止",
  competition_entry: "参赛方式",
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
export const entryModes = { individual: "个人", team: "组队", either: "个人或组队都行" };
export function competitionField(event: OwnedEvent) {
  return (
    !!event.info.competition_entry ||
    !!creationCard(eventTemplate(event.template_id ?? event.kind)).competition
  );
}
export function scheduleText(info: EventInfo) {
  if (info.untimed) return "不设时间，手动推进";
  if (info.time_pending) return "时间待定";
  if (!info.starts_at) return "还没填";
  const { date, hours } = describeTime(info.starts_at, info.ends_at);
  return date + " " + hours;
}

export function settingValue(name: Field, event: OwnedEvent) {
  const { info } = event;
  switch (name) {
    case "time":
      return scheduleText(info);
    case "capacity":
      return info.capacity
        ? "最多 " + info.capacity + " 人" + (waitlistEnabled(info) ? "，满了排候补" : "，不排候补")
        : "不限";
    case "join_policy":
      return joinOptions[event.join_policy].label;
    case "registration_paused":
      return event.registration_paused
        ? "已暂停"
        : event.join_deadline && Date.parse(event.join_deadline) <= Date.now()
          ? "已截止"
          : "正在开放";
    case "join_deadline":
      return toInputTime(event.join_deadline).replace("T", " ") || "不设截止";
    case "competition_entry":
      return info.competition_entry ? entryModes[info.competition_entry] : "还没选";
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
    competition_entry: info.competition_entry,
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
  if (name === "competition_entry") return { competition_entry: form.competition_entry };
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
export function expectedPromotions(event: OwnedEvent, edit: EventEdit, now: number) {
  if (event.status !== "published" || event.info.untimed || edit.capacity === undefined) return 0;
  if (event.info.starts_at && Date.parse(event.info.starts_at) <= now) return 0;
  if (
    event.info.capacity === null ||
    (edit.capacity !== null && edit.capacity <= event.info.capacity)
  )
    return 0;
  const available =
    edit.capacity === null ? Infinity : Math.max(0, edit.capacity - event.member_count);
  return Math.min(event.waitlisted_count ?? 0, available);
}
