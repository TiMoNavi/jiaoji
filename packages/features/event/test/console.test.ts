import { expect, it, vi } from "vitest";
import {
  DEFAULT_EVENT_SETTINGS,
  EMPTY_EVENT_INFO,
  joinOptions,
  startingTemplates,
  type ActivityList,
  type OwnedEvent,
  type PhaseSchedule,
} from "@jiaoji/schema";
import { availableActions, cancellationCount } from "../src/manage/actions";
import { tabs, destination, following } from "../src/manage/navigation";
import { eventStage, afterPublish, attendance, progress } from "../src/manage/overview-model";
import {
  checkEdit,
  competitionField,
  editFields,
  expectedPromotions,
  fieldEdit,
  fieldLabels,
  fieldNotice,
  fieldOf,
  settingValue,
  type Field,
} from "../src/manage/field-model";

const slot = (n: number) => new Date(Date.UTC(2027, 0, 16, 1 + n)).toISOString();
const info = {
  ...EMPTY_EVENT_INFO,
  title: "纸桥开放日",
  description: "一起造座桥",
  location: "手作教室",
  starts_at: slot(0),
  ends_at: slot(3),
};
const event: OwnedEvent = {
  id: "event",
  status: "draft",
  code: null,
  kind: "casual",
  audience: "",
  join_policy: "open",
  people_visibility: "members",
  registration_paused: false,
  join_deadline: null,
  announcement: "",
  settings: DEFAULT_EVENT_SETTINGS,
  info,
  member_count: 0,
  pending_count: 0,
  is_owner: true,
};

const published: OwnedEvent = {
  ...event,
  status: "published",
  member_count: 12,
  pending_count: 4,
  waitlisted_count: 3,
};
const plan: PhaseSchedule = {
  event_id: "event",
  revision: 2,
  template_id: "casual",
  profile_version: 1,
  manual_phase: null,
  time_zone: "Asia/Shanghai",
  current_phase: "gather",
  next_at: null,
  in_gap: false,
  ended: false,
  legacy: false,
  phases: [
    { id: "start", period: "before", label: "先报名", goal: "了解活动" },
    { id: "gather", period: "live", label: "集合", goal: "签到" },
    { id: "group", period: "live", label: "动手", goal: "搭纸桥" },
    { id: "finish", period: "after", label: "结束", goal: "回顾" },
  ],
};
const list: ActivityList = {
  role: "organizer",
  participant: false,
  onsite: true,
  items: [
    {
      id: "entry",
      title: "主会场",
      open: true,
      version: 1,
      links: {},
      kind: "checkin",
      config: { opens_at: null, item_id: null },
      data: {
        checked_in_at: null,
        present: [
          { user_id: "active", at: slot(1), by: "scan" },
          { user_id: "unverified", at: slot(1), by: "organizer", historical: true },
        ],
      },
    },
  ],
};

it("四栏覆盖全部旧链接，未知锚点回首页，实例保持原编号", () => {
  expect(Object.values(tabs).map((tab) => tab.title)).toEqual(["首页", "报名的人", "现场", "设置"]);
  const anchors = {
    home: ["top", "now", "overview", "setup", "invite", "announcement", "recap", "code", "next"],
    people: ["members", "roster", "checkin-members"],
    live: ["timeline", "steps", "activities", "activity-1234", "entries", "content"],
    settings: [
      "edit",
      "registration",
      "questions",
      "assistant",
      "visibility",
      "moderation",
      "report",
      "actions",
      "admins",
    ],
  };
  for (const [tab, values] of Object.entries(anchors))
    for (const anchor of values) {
      expect(destination("#event-" + anchor)).toEqual({ tab, anchor });
    }
  expect(destination("#unknown")).toEqual({ tab: "home", anchor: "overview" });
});

it("每个资料项只改对应字段，活动原模板不变", () => {
  for (const key of Object.keys(fieldLabels) as Field[]) {
    const { tab, anchor } = destination("#event-change-" + key);
    expect(tab).toBe("settings");
    expect(fieldOf(anchor)).toBe(key);
    const shortcut = following(destination("#event-reschedule"), "#event-change-" + key);
    expect(shortcut.tab).toBe("settings");
    expect(shortcut.returnTab).toBe("home");
    expect(fieldOf(shortcut.anchor)).toBe(key);
    const patch = fieldEdit(key, editFields(event), event);
    expect(patch).not.toHaveProperty("kind");
    expect(patch).not.toHaveProperty("template_id");
    if (!["time", "capacity"].includes(key)) expect(Object.keys(patch)).toEqual([key]);
  }
  expect(fieldOf("change-constructor")).toBeUndefined();
  for (const template of startingTemplates) {
    const current = { ...event, template_id: template.id, kind: template.kind };
    expect(competitionField(current)).toBe(!!template.creation?.competition);
  }
});
it("只保存当前一项，其他管理员同时改动同项时必须重新打开", () => {
  const form = {
    ...editFields(published),
    title: "新名称",
    description: "",
    capacity: "88",
    location: "地点待定",
  };
  expect(fieldEdit("location", form, published)).toEqual({ location: "地点待定" });
  expect(fieldEdit("description", form, published)).toEqual({ description: "" });
  const changed = { ...published, info: { ...info, title: "同事已修改" } };
  expect(checkEdit("title", form, published, changed).issue).toContain("刚有更新");
  expect(checkEdit("location", form, published, changed).issue).toBe("");
  expect(checkEdit("capacity", { ...form, capacity: "0" }, event, event).issue).toContain("5000");
  expect(checkEdit("time", { ...form, ends: form.starts }, event, event).issue).toContain("晚于");
});
it("待定、手动和具体时间互斥，改回原时刻不丢秒数", () => {
  const form = editFields(published);
  const edit = fieldEdit("time", { ...form, time_pending: true }, published);
  expect(edit).toEqual({ time_pending: true, untimed: false, starts_at: null, ends_at: null });
  const pending = { ...published, info: { ...info, ...edit } };
  expect(settingValue("time", pending)).toBe("时间待定");
  expect(eventStage(pending, Date.parse(slot(1)))).toBe("未开始");
  expect(afterPublish(pending, "未开始").hint).toContain("时间待定");
  expect(
    eventStage({ ...pending, info: { ...info, untimed: true, starts_at: null, ends_at: null } }, 0),
  ).toBe("进行中");
  const seconds = { ...published, info: { ...info, starts_at: "2027-01-16T01:00:19.314Z" } };
  expect(fieldEdit("time", editFields(seconds), seconds).starts_at).toBe(seconds.info.starts_at);
});
it("有名额默认排候补，可以关闭，活动开始后不再自动补", ({ onTestFinished }) => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse(slot(-1)));
  onTestFinished(() => clock.mockRestore());
  const form = { ...editFields(published), capacity: "12" };
  expect(fieldEdit("capacity", form, published)).toEqual({ capacity: 12, waitlist_enabled: true });
  expect(fieldEdit("capacity", { ...form, waitlist_enabled: false }, published)).toEqual({
    capacity: 12,
    waitlist_enabled: false,
  });
  const full = { ...published, info: { ...info, capacity: 12 }, pending_count: 0 };
  expect(afterPublish(full, "未开始").hint).toContain("排候补");
  expect(expectedPromotions(full, { capacity: 14 }, Date.parse(slot(-1)))).toBe(2);
  expect(expectedPromotions(full, { capacity: null }, Date.parse(slot(-1)))).toBe(3);
  expect(expectedPromotions(full, { capacity: 14 }, Date.parse(slot(0)))).toBe(0);
  for (const join_policy of Object.keys(joinOptions) as OwnedEvent["join_policy"][]) {
    expect(settingValue("join_policy", { ...full, join_policy })).toBe(
      joinOptions[join_policy].label,
    );
  }
});
it("从已开场改回未开始时，按保存后的余位递补。仅改地点、改结束时间不触发递补", () => {
  const current = {
    ...published,
    info: { ...info, capacity: 14, waitlist_enabled: false },
    join_policy: "approval" as const,
  };
  const now = Date.parse(slot(0));
  const future = { starts_at: slot(1) };
  const pending = { time_pending: true, starts_at: null, ends_at: null, untimed: false };
  const manual = {
    ...current,
    info: { ...current.info, ...pending, time_pending: false, untimed: true },
  };
  for (const owned of [current, manual]) {
    const edit = { ...future, untimed: false, ends_at: slot(3) };
    for (const time of [pending, edit]) {
      const notice = fieldNotice("time", owned, time, now);
      expect(notice?.note).toContain("通知 12 位已报名的人");
      expect(notice?.note).toContain("原候补按顺序优先递补，最多 2 人");
      expect(notice?.note).not.toContain("待审核");
      expect(notice?.button).toBe("保存并通知最多 14 人");
    }
  }
  expect(expectedPromotions(current, future, now - 1)).toBe(0);
  expect(expectedPromotions(current, future, Date.parse(slot(1)))).toBe(0);
  expect(expectedPromotions(current, pending, Date.parse(slot(3)))).toBe(0);
  expect(expectedPromotions(current, { ends_at: slot(4) }, now)).toBe(0);
  expect(fieldNotice("location", current, { location: "二楼" }, now)?.button).toBe(
    "保存并通知 12 人",
  );
  expect(fieldNotice("time", { ...current, status: "draft" }, future, now)).toBeUndefined();
  expect(fieldNotice("time", { ...current, status: "cancelled" }, future, now)).toBeUndefined();
});

it("改为谁都能来先补原队列，原申请占剩余名额。排新候补与否影响通知上限", () => {
  const before = Date.parse(slot(-1));
  const current: OwnedEvent = {
    ...published,
    join_policy: "approval",
    info: { ...info, capacity: 14 },
  };
  const open = { join_policy: "open" as const };
  const notice = fieldNotice("join_policy", current, open, before);
  expect(notice?.note).toContain("原候补按顺序优先递补，最多 2 人");
  expect(notice?.note).toContain("4 份待审核申请");
  expect(notice?.note).toContain("合计最多新增 2 位参加者");
  expect(notice?.button).toBe("保存并通知最多 6 人");
  const stopped = { ...current, info: { ...current.info, waitlist_enabled: false } };
  const limited = fieldNotice("join_policy", stopped, open, before);
  expect(limited?.note).toContain("满额后其余申请仍待审核");
  expect(limited?.button).toBe("保存并通知最多 2 人");
  const full = fieldNotice("join_policy", { ...stopped, member_count: 15 }, open, before);
  expect(full?.note).toContain("本次不发通知");
  expect(full?.button).toBe("保存");
  const started = fieldNotice("join_policy", current, open, Date.parse(slot(0)));
  expect(started?.note).not.toContain("递补");
  expect(started?.button).toBe("保存并通知最多 4 人");
});

it("增额和取消上限也会处理开放报名下的旧申请，不重复计算同一个空位", () => {
  const before = Date.parse(slot(-1));
  const current = { ...published, info: { ...info, capacity: 12 } };
  const raised = fieldNotice("capacity", current, { capacity: 13 }, before);
  expect(raised?.note).toContain("合计最多新增 1 位参加者");
  expect(raised?.button).toBe("保存并通知最多 5 人");
  const unlimited = fieldNotice("capacity", current, { capacity: null }, before);
  expect(unlimited?.button).toBe("保存并通知最多 7 人");
  expect(unlimited?.note).not.toContain("满额后");
  expect(fieldNotice("capacity", current, { capacity: 11 }, before)).toBeUndefined();
  expect(fieldNotice("capacity", current, { waitlist_enabled: false }, before)).toBeUndefined();
});

it.each([false, true])("名单不限人数，切回普通报名保留名额和候补开关 %s", (waitlist_enabled) => {
  const roster: OwnedEvent = {
    ...published,
    join_policy: "roster",
    info: { ...info, capacity: 2, waitlist_enabled },
    member_count: 1,
    pending_count: 0,
  };
  const settings = settingValue("capacity", roster);
  expect(settings).toContain("名单不限。普通报名限 2 人");
  expect(settings).toContain(waitlist_enabled ? "可候补" : "不候补");
  expect(expectedPromotions(roster, { capacity: 4 }, Date.parse(slot(-1)))).toBe(0);
  expect(expectedPromotions(roster, { starts_at: slot(1) }, Date.parse(slot(0)))).toBe(0);
  const form = editFields(roster);
  const edit = fieldEdit("join_policy", { ...form, join_policy: "open" }, roster);
  expect(edit).toEqual({ join_policy: "open" });
  const reopened = { ...roster, join_policy: edit.join_policy! };
  expect(settingValue("capacity", reopened)).toBe(
    waitlist_enabled ? "最多 2 人，满了排候补" : "最多 2 人，不排候补",
  );
  expect(expectedPromotions(roster, edit, Date.parse(slot(-1)))).toBe(1);
});

it("首页在审核、邀请、签到、下一步、结束和回顾间切换", () => {
  const visits = attendance(list);
  expect(afterPublish(published, "未开始").title).toBe("去审核");
  expect(afterPublish({ ...published, pending_count: 0 }, "未开始").title).toBe("发邀请");
  expect(afterPublish(published, "进行中", plan, visits).title).toBe("打开签到码");
  expect(afterPublish(published, "进行中", plan, { ...visits!, here: 12 }).title).toBe(
    "进入“动手”",
  );
  expect(progress({ ...plan, current_phase: "finish" }).next).toBeUndefined();
  expect(progress({ ...plan, current_phase: "start" }).next?.id).toBe("gather");
  const last = { ...plan, current_phase: "group" };
  expect(progress(last).next).toBeUndefined();
  expect(afterPublish(published, "进行中", last, visits).title).toBe("结束活动");
  expect(afterPublish({ ...published, is_owner: false }, "进行中", last, visits).title).not.toBe(
    "结束活动",
  );
  expect(afterPublish(published, "已结束", last, visits).title).toBe("发回顾");
});
it("不同场次去重，不计历史签到，不给普通成员显示管理数据", () => {
  const extra = { ...list.items[0], id: "second", open: false };
  const visits = attendance({ ...list, items: [...list.items, extra] });
  expect(visits?.here).toBe(1);
  expect(visits?.desks).toHaveLength(1);
  expect(attendance({ ...list, role: "member" })).toBeUndefined();
  expect(afterPublish(published, "已结束", plan, { desks: [], here: 0 }).headline).toBe(
    "未记录签到",
  );
});
it("只有创建者能取消活动，已取消和已结束不会出现取消，草稿只能复制或删除", () => {
  expect(availableActions(published, "未开始", false)).toContain("cancel");
  expect(availableActions({ ...published, is_owner: false }, "进行中", false)).toEqual([]);
  expect(availableActions(published, "已结束", false)).toEqual(["duplicate"]);
  const cancelled = { ...published, status: "cancelled" as const };
  expect(eventStage(cancelled, 0)).toBe("已取消");
  expect(availableActions(cancelled, "已取消", false)).toEqual([]);
  expect(afterPublish(cancelled, "已取消").href).toBe("#event-report");
  expect(cancellationCount(published)).toBe(19);
  expect(availableActions(event, "草稿", false)).toEqual(["duplicate", "delete"]);
  expect(availableActions(event, "草稿", true)).toEqual(["delete"]);
});
it("签到码只列当前可取码的场次，定时开放后仍沿用同名编号", () => {
  const gate = list.items[0];
  if (!("checked_in_at" in gate.data)) throw new Error("需要签到实例");
  const first = { ...gate, config: { opens_at: slot(2), item_id: null } } as typeof gate;
  const live = { ...list, items: [first, { ...gate, id: "entry-b" }] };
  const visits = attendance(live, undefined, Date.parse(slot(1)));
  expect(visits?.desks.map((row) => row.caption)).toEqual(["主会场 · 2"]);
  expect(visits?.nextAt).toBe(Date.parse(slot(2)));
  expect(attendance(live, undefined, Date.parse(slot(2)))?.desks).toHaveLength(2);
  const scheduled = { ...list, items: [first] };
  expect(
    afterPublish(published, "进行中", plan, attendance(scheduled, undefined, Date.parse(slot(1))))
      .href,
  ).not.toBe("#event-code");
});
it("分场签到须有关联日程且环节可用，未开放的场次仍保留有效到场统计", () => {
  const gate = {
    ...list.items[0],
    links: { sessions: "day" },
    config: { item_id: "stage", opens_at: null },
  } as ActivityList["items"][number];
  const schedule: ActivityList["items"][number] = {
    kind: "schedule",
    id: "day",
    title: "日程",
    version: 1,
    open: true,
    links: {},
    config: {
      items: [
        {
          id: "stage",
          title: "分会场",
          starts_at: slot(1),
          ends_at: null,
          track: "",
          location: "",
          speaker: "",
          description: "",
        },
      ],
    },
    data: { favorites: [] },
  };
  const session = (source: ActivityList["items"]) =>
    attendance({ ...list, items: [gate, ...source] });
  expect(session([])?.desks).toHaveLength(0);
  expect(session([{ ...schedule, open: false }])?.desks).toHaveLength(0);
  expect(session([{ ...schedule, config: { items: [] } }])?.desks).toHaveLength(0);
  expect(session([schedule])?.desks).toHaveLength(1);
  expect(session([])?.here).toBe(1);
});
