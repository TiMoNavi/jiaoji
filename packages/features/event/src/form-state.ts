/** 时间和数字保留输入格式，保存时转成接口需要的结构 */
import { defaultEventKind, EMPTY_EVENT_INFO, EventEdit } from "@jiaoji/schema";
import type { EventInfo, EventKind, JoinPolicy, OwnedEvent } from "@jiaoji/schema";
import { fromInputTime, toInputTime } from "@jiaoji/web-kit/event/format";

export type FormState = {
  title: string;
  description: string;
  untimed: boolean;
  starts: string;
  ends: string;
  location: string;
  kind: EventKind;
  join_policy: JoinPolicy;
  subtitle: string;
  keywords: string;
  organizer_name: string;
  capacity: string;
  fee: string;
  audience: string;
  highlights: { title: string; text: string }[];
  agenda: { time: string; title: string }[];
  notes: string;
};

export function toFormState(event: OwnedEvent | null): FormState {
  const info = event?.info ?? EMPTY_EVENT_INFO;
  return {
    title: info.title,
    description: info.description,
    untimed: !!info.untimed,
    starts: toInputTime(info.starts_at),
    ends: toInputTime(info.ends_at),
    location: info.location,
    kind: event?.kind ?? defaultEventKind,
    join_policy: event?.join_policy ?? "open",
    subtitle: info.subtitle,
    keywords: info.keywords.join(" "),
    organizer_name: info.organizer_name,
    capacity: info.capacity ? String(info.capacity) : "",
    fee: info.fee,
    audience: event?.audience ?? "",
    highlights: info.highlights,
    agenda: info.agenda,
    notes: info.notes.join("\n"),
  };
}

export function timingChange(event: OwnedEvent | null, form: FormState) {
  if (event?.status !== "published" || !!event.info.untimed === form.untimed) return;
  return form.untimed ? "改为手动推进" : "恢复按时间推进";
}

export function splitKeywords(value: string) {
  return [...new Set(value.split(/[\s,，、#]+/).filter(Boolean))];
}

export function toEdit(form: FormState) {
  const capacity = form.capacity.trim() ? Number(form.capacity) : null;
  return {
    title: form.title.trim(),
    description: form.description.trim(),
    untimed: form.untimed,
    starts_at: form.untimed ? null : fromInputTime(form.starts),
    ends_at: form.untimed ? null : fromInputTime(form.ends),
    location: form.location.trim(),
    kind: form.kind,
    join_policy: form.join_policy,
    subtitle: form.subtitle.trim(),
    keywords: splitKeywords(form.keywords),
    organizer_name: form.organizer_name.trim(),
    capacity,
    fee: form.fee.trim(),
    audience: form.audience.trim(),
    // 空行直接忽略
    highlights: form.highlights.filter((item) => item.title.trim() || item.text.trim()),
    agenda: form.agenda.filter((item) => item.time.trim() || item.title.trim()),
    notes: form.notes
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  };
}

const LABELS: Record<string, string> = {
  title: "名称",
  description: "简介",
  starts_at: "开始时间",
  ends_at: "结束时间",
  location: "地点",
  subtitle: "副标题",
  keywords: "关键词（最多 4 个，每个最多 10 个字）",
  organizer_name: "主办方名称",
  capacity: "名额（请填 1 到 5000 的整数）",
  fee: "费用",
  audience: "面向人群",
  highlights: "活动亮点（请填写亮点标题）",
  agenda: "活动安排（每条都要写明时间和内容）",
  notes: "参与须知（最多 8 条，每条 120 字以内）",
};

/** 保存前在浏览器里先查一遍，能指出是哪一栏 */
export function checkForm(form: FormState) {
  const result = EventEdit.safeParse(toEdit(form));
  if (result.success) {
    const { starts_at, ends_at } = result.data;
    if (starts_at && ends_at && Date.parse(ends_at) <= Date.parse(starts_at)) {
      return { edit: null, problem: "结束时间要晚于开始时间。" };
    }
    return { edit: result.data, problem: "" };
  }
  const field = String(result.error.issues[0]?.path[0] ?? "");
  return { edit: null, problem: `请检查「${LABELS[field] ?? field}」` };
}

/** 海报预览用：超长的内容先截到上限 */
export function previewInfo(form: FormState): EventInfo {
  const edit = toEdit(form);
  return {
    ...EMPTY_EVENT_INFO,
    title: edit.title,
    subtitle: edit.subtitle,
    keywords: edit.keywords.slice(0, 4).map((word) => word.slice(0, 10)),
    description: edit.description,
    untimed: edit.untimed,
    starts_at: edit.starts_at,
    ends_at: edit.ends_at,
    location: edit.location,
    organizer_name: edit.organizer_name,
    capacity:
      edit.capacity && Number.isInteger(edit.capacity) && edit.capacity > 0 && edit.capacity <= 5000
        ? edit.capacity
        : null,
    fee: edit.fee,
  };
}
