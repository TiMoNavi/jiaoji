import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  DEFAULT_EVENT_SETTINGS,
  EMPTY_EVENT_INFO,
  PhaseLimits,
  PhaseSchedule,
  SavePhaseSchedule,
  missingForPublish,
  startingTemplates,
  type OwnedEvent,
  type StartingTemplate,
} from "@jiaoji/schema";
import { eventStage, publishIssues } from "../src/manage/overview-model";
import { checkForm, toFormState, previewInfo } from "../src/form-state";
import { entryChoices } from "../src/manage/entries-model";
import {
  address,
  destinations,
  focusTitles,
  highlighted,
  toggleFocus,
} from "../src/manage/timeline-options";
import {
  addedStep,
  affectsCurrent,
  deletionIssue,
  earlyStep,
  editorFields,
  inTimeZone,
  moveStep,
  scheduleChange,
} from "../src/manage/timeline-model";

const manual = { untimed: true, starts_at: null, ends_at: null };
const details = {
  ...EMPTY_EVENT_INFO,
  ...manual,
  title: "河畔的风筝",
  description: "傍晚一起做风筝",
  location: "南岸",
};
const event: OwnedEvent = {
  id: randomUUID(),
  code: null,
  status: "published",
  kind: "custom",
  join_policy: "open",
  people_visibility: "members",
  audience: "",
  registration_paused: false,
  join_deadline: null,
  announcement: "",
  settings: DEFAULT_EVENT_SETTINGS,
  info: details,
  member_count: 112,
  pending_count: 1,
  is_owner: true,
};

const timezone = "Asia/Shanghai";
function schedule(initial: StartingTemplate = startingTemplates[0]!) {
  return PhaseSchedule.parse({
    event_id: event.id,
    template_id: initial.id,
    phases: initial.phases,
    profile_version: 1,
    revision: 3,
    time_zone: timezone,
    legacy: false,
    ended: false,
    manual_phase: null,
    next_at: null,
    in_gap: false,
    current_phase: initial.phases[0]!.id,
  });
}

it("显式选择手动后忽略暂存起止时间，能够发布，真实结束前始终为进行中", () => {
  const form = { ...toFormState(event), starts: "2027-05-10T09:00", ends: "2027-05-10T18:00" };
  expect(checkForm(form).edit).toMatchObject(manual);
  expect(missingForPublish(previewInfo(form))).toEqual([]);
  expect(publishIssues(event, undefined, { overview: null, busy: false, error: "" })).toEqual([]);
  expect(eventStage(event, 0)).toBe("进行中");
  const ended = { ...event, info: { ...details, ends_at: "2027-05-10T02:14:00Z" } };
  expect(eventStage(ended, Date.parse(ended.info.ends_at))).toBe("已结束");
  expect(checkForm({ ...form, untimed: false }).edit?.starts_at).toBe("2027-05-10T09:00:00+08:00");
  expect(
    missingForPublish(previewInfo({ ...form, untimed: false, starts: "", ends: "" })),
  ).toContain("开始时间");
});

it.each(startingTemplates)("$name 可以缩至一步，也能排十二步，保留未编辑的主按钮", (initial) => {
  const plan = schedule(initial);
  const fields = editorFields(plan);
  const first = fields[0];
  const single = scheduleChange(plan, [first], manual, false);
  expect(single.phases).toEqual([plan.phases[0]]);
  const full = Array.from({ length: PhaseLimits.max - 1 }, (_, i) => addedStep(i + 2));
  const saved = scheduleChange(plan, [first, ...full], manual, false);
  expect(new Set(saved.phases.map((item) => item.id)).size).toBe(PhaseLimits.max);
  expect(saved.phases.at(-1)?.guide.steps).toHaveLength(0);
  expect(() => scheduleChange(plan, [first, ...full, addedStep(13)], manual, false)).toThrow();
});

it("保存当前步骤、改时区、移动当前项需要提示，后续步骤编辑不会误触", () => {
  const plan = schedule();
  const fields = [...editorFields(plan), addedStep(7)];
  const input = scheduleChange(plan, fields, manual, false);
  expect(affectsCurrent(plan, input)).toBe(false);
  expect(affectsCurrent(plan, { ...input, time_zone: "UTC" })).toBe(true);
  const later = fields.map((item, i) => (i ? { ...item, goal: "试试新的方向" } : item));
  expect(affectsCurrent(plan, scheduleChange(plan, later, manual, false))).toBe(false);
  const now = fields.map((item, i) => (i ? item : { ...item, goal: "改当前目标" }));
  expect(affectsCurrent(plan, scheduleChange(plan, now, manual, false))).toBe(true);
  expect(affectsCurrent(plan, scheduleChange(plan, moveStep(fields, 0, 1), manual, false))).toBe(
    true,
  );
  expect(() => scheduleChange(plan, fields.slice(1), manual, false)).toThrow("正在进行");
  expect(deletionIssue(fields, fields[0].id, plan.current_phase)).toContain("正在");
  expect(deletionIssue([fields[0]], fields[0].id, null)).toContain("至少留一步");
  expect(deletionIssue(fields, fields[1].id, plan.current_phase)).toBeUndefined();
});

it("重排不挪时间，时间倒序有提示；跨时区仍按原编号保留毫秒", () => {
  const plan = schedule();
  const base = plan.phases[0]!;
  const instant = (h: number) => new Date(Date.UTC(2028, 2, 7, h, 0, 12, 345)).toISOString();
  plan.phases = [0, 1].map((n) => ({
    ...base,
    period: "live",
    id: "item_" + n,
    starts_at: instant(n),
    until: instant(n + 1),
  }));
  plan.current_phase = "item_0";
  const dates = { starts_at: instant(0), ends_at: instant(2) };
  const fields = editorFields(plan);
  const moved = moveStep(fields, 0, 1);
  expect(moved[0]).toEqual(fields[1]);
  expect(earlyStep(moved, 1)).toBe(true);
  expect(() => scheduleChange(plan, moved, dates, false)).toThrow("时间比前面");
  const converted = inTimeZone(plan, moved, "UTC");
  const saved = scheduleChange(
    { ...plan, time_zone: "UTC" },
    moveStep(converted, 1, 0),
    dates,
    false,
  );
  expect(saved.phases).toEqual(plan.phases);
});

it("同类多个入口独立突出并可指定主按钮与小步，未开放实例保留标识", () => {
  const first = { kind: "checkin" as const, id: randomUUID(), open: true, title: "入口甲" };
  const second = { ...first, id: randomUUID(), open: false, title: "入口乙" };
  const entries = entryChoices(DEFAULT_EVENT_SETTINGS, [first, second]);
  const item = addedStep(1);
  item.guide.focus = [first.kind];
  const labels = focusTitles(item.guide, entries);
  expect(labels).toEqual([first.title, second.title]);
  const next = toggleFocus(item.guide, first, entries);
  expect(highlighted(next, first)).toBe(false);
  expect(highlighted(next, second)).toBe(true);
  const options = destinations(entries, item.guide.button);
  const chosen = options.find(({ prompt }) => address(prompt) === second.id)!;
  expect(chosen.title).toContain("未开放");
  expect(chosen.prompt).toMatchObject({ activity_id: second.id, target: second.kind });
  const plan = { ...schedule(), current_phase: null };
  const guide = {
    ...next,
    button: chosen.prompt,
    steps: Array.from({ length: 5 }, () => chosen.prompt),
  };
  const change = scheduleChange(plan, [{ ...item, guide }], manual, false);
  expect(SavePhaseSchedule.parse(change).phases[0].guide).toEqual(guide);
  guide.steps.push(chosen.prompt);
  expect(() => scheduleChange(plan, [{ ...item, guide }], manual, false)).toThrow();
});
