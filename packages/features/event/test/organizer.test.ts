import { expect, it } from "vitest";
import {
  ACTIVITY_KINDS,
  BLOCKS,
  DEFAULT_EVENT_SETTINGS,
  EMPTY_EVENT_INFO,
  blockDefinition,
  widgetIds,
  type OwnedEvent,
  type EventPhase,
  type PhaseSchedule,
  type AssistantConfig,
} from "@jiaoji/schema";
import {
  activityList,
  afterPublish,
  eventStage,
  publishIssues,
  pendingTasks,
  type Setup,
} from "../src/manage/overview-model";
import {
  editable,
  initialFields,
  inTimeZone,
  scheduleChange,
  timeField,
  timeInstant,
} from "../src/manage/timeline-model";
import { copyRequestId } from "../src/manage/actions";
import { choices } from "../src/manage/assistant";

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
const setup: Setup = {
  created: true,
  state: "ready",
  template_id: "casual",
  issues: [],
  activities: [
    { kind: "checkin", open: false, id: "old", title: "入口一", links: {} },
    { kind: "checkin", open: true, id: "active", title: "主会场", links: {} },
  ],
};
const roster = { overview: null, busy: false, error: "" };

function phase(id: string, index: number): EventPhase {
  const step = { label: "了解活动", target: "info" as const };
  return {
    id,
    label: "第" + (index + 1) + "段",
    goal: "现场交流",
    guide: {
      headline: "认识隔壁的伙伴",
      button: step,
      steps: [step, step, step],
      via: "discover",
      focus: ["plaza"],
    },
    ...(index > 0 ? { starts_at: slot(index - 1) } : {}),
    ...(index < 4 ? { until: slot(index) } : {}),
  };
}
const schedule: PhaseSchedule = {
  event_id: "event",
  revision: 7,
  profile_version: 3,
  template_id: "casual",
  time_zone: "Asia/Shanghai",
  current_phase: "icebreak",
  manual_phase: null,
  next_at: slot(1),
  in_gap: false,
  ended: false,
  legacy: false,
  phases: ["checkin", "icebreak", "group", "free", "after"].map(phase),
};

it("总览保留原有八类入口的开关和链接，同类优先定位开启的场次", () => {
  const rows = activityList(setup, event);
  const closed = ["日程", "组队", "作品", "比赛", "打卡", "抽奖"];
  expect(rows).toEqual(
    expect.arrayContaining([
      ...closed.map((label) => ({ label, link: "#event-activities", active: false })),
      { label: "签到", link: "#event-activity-active", active: true },
      { label: "广场", link: "#event-entries", active: true },
    ]),
  );
});

const memberLabels = new Set(
  BLOCKS.filter((item) => item.engine !== "widget" && item.pages.includes("member")).map(
    (item) => item.home.panelTitle ?? item.label,
  ),
);
const withoutWidgets = {
  ...event,
  settings: { ...event.settings, entrances: { removed: [...widgetIds] } },
};

it.each(ACTIVITY_KINDS)("开启 %s 后只展示有参加者页的板块，核对每项状态和跳转", (kind) => {
  const block = blockDefinition(kind);
  const activities = [{ kind, id: "selected", title: block.title, open: true, links: {} }];
  const rows = activityList({ ...setup, activities }, withoutWidgets);
  const selected = block.pages.includes("member") ? (block.home.panelTitle ?? block.label) : null;
  expect(rows).toEqual(
    Array.from(memberLabels, (label) => ({
      label,
      active: label === selected,
      link: label === selected ? "#event-activity-selected" : "#event-activities",
    })),
  );
});

it("仅有管理页的板块即使开启也不改变参加者入口", () => {
  const kinds = ACTIVITY_KINDS.filter((kind) => !blockDefinition(kind).pages.includes("member"));
  expect(kinds.length).toBeGreaterThan(0);
  const activities = kinds.map((kind) => ({ kind, id: kind, title: kind, open: true, links: {} }));
  expect(activityList({ ...setup, activities }, event)).toEqual(
    activityList({ ...setup, activities: [] }, event),
  );
});

it("默认和手动加入的小组件按说明展示参加者入口", () => {
  for (const order of [undefined, [...widgetIds]]) {
    const settings = { ...event.settings, entrances: { order } };
    const rows = activityList({ ...setup, activities: [] }, { ...event, settings });
    const titles = widgetIds
      .map(blockDefinition)
      .filter(
        ({ pages, integration }) =>
          pages.includes("member") && (order !== undefined || integration?.initial === "always"),
      )
      .map((item) => item.title);
    expect(rows.map((item) => item.label)).toEqual([...new Set([...memberLabels, ...titles])]);
    expect(rows.filter((item) => item.active)).toEqual(
      titles.map((label) => ({ label, link: "#event-entries", active: true })),
    );
  }
});

it("总览按本场入口合并重名的提示，关闭的同名项不抢占开启项的链接", () => {
  const widgets = [
    {
      kind: "plaza" as const,
      title: "签到",
      id: "6987134d-5ec2-49d9-8382-cd5fb06f4744",
      open: true,
    },
    {
      kind: "plaza" as const,
      title: "签到",
      id: "d66688a7-2215-488d-8c64-7faf8bdac9f8",
      open: false,
    },
  ];
  const settings = { ...event.settings, entrances: { widgets } };
  const rows = activityList(setup, { ...event, settings });
  expect(rows.filter((item) => item.label.startsWith("签到"))).toEqual([
    { label: "签到 × 2", link: "#event-activity-active", active: true },
  ]);
  expect(
    activityList({ ...setup, activities: [] }, { ...event, settings }).find(
      (item) => item.label === "签到",
    ),
  ).toMatchObject({ active: true, link: "#event-entries" });
});

it("切换会场时区保留已编辑的主线与实际时刻", () => {
  const fields = initialFields(editable(schedule)!, schedule.time_zone);
  fields[1].until = "2027-01-16T09:42";
  fields[2].headline = "试试新的折法";
  const next = inTimeZone(schedule, fields, "UTC");
  const saved = scheduleChange({ ...schedule, time_zone: "UTC" }, next, info, false);
  expect(next[1].until).toEqual("2027-01-16T01:42");
  expect(saved.phases[1].until).toEqual("2027-01-16T01:42:00.000Z");
  expect(saved.phases[2].guide.headline).toBe(fields[2].headline);
  expect(saved.phases[4]).toEqual(schedule.phases[4]);
});

it("草稿只拦截必填资料、名单与未完成配置，允许不设置板块直接发布", () => {
  const source = {
    ...setup,
    state: "pending" as const,
    issues: [
      {
        activity_id: "active",
        kind: "checkin" as const,
        field: "config" as const,
        message: "补齐签到",
      },
    ],
  };
  const result = publishIssues(
    { ...event, info: EMPTY_EVENT_INFO, join_policy: "roster" },
    source,
    roster,
  );
  expect(result.map((x) => x.href)).toEqual(["#event-edit", "#event-roster", "#event-setup"]);
  expect(pendingTasks(source).map((row) => row.href)).toEqual(["#event-activity-active"]);
  expect(publishIssues(event, { ...source, state: "ready" }, roster)).toEqual([]);
  expect(activityList(source, event).find((row) => row.label === "签到")?.active).toBe(false);
  expect(publishIssues(event, setup, roster)).toEqual([]);
});

it("草稿不受旧日期误判，开场和结束边界决定下一步", () => {
  const started = { ...event, status: "published" as const, pending_count: 2 };
  expect(eventStage(event, Date.parse(slot(3)))).toBe("草稿");
  expect(eventStage(started, Date.parse(slot(-1)))).toBe("未开始");
  expect(eventStage(started, Date.parse(slot(0)))).toBe("进行中");
  expect(eventStage(started, Date.parse(slot(3)))).toBe("已结束");
  expect(afterPublish(started, "未开始").href).toBe("#event-members");
  expect(afterPublish(started, "进行中", schedule).href).toBe("#event-next");
  expect(afterPublish(started, "已结束").href).toBe("#event-recap");
  expect(afterPublish(started, "已结束").alternative?.href).toBe("#event-home-duplicate");
});

it("同一场复制失败可沿用原编号，另一场不会复用", () => {
  const cache = new Map<string, string>();
  const storage = {
    getItem: (key: string) => cache.get(key) ?? null,
    setItem: (k: string, v: string) => cache.set(k, v),
  };
  const first = copyRequestId("one", () => "first", storage);
  expect(copyRequestId("one", () => "second", storage)).toBe(first);
  expect(copyRequestId("two", () => "other", storage)).toBe("other");
});

it("助手只列出适用角色的能力，保留未开启的说明，不替主办方勾选", () => {
  const config: AssistantConfig = {
    name: "引导员",
    instructions: "",
    preset: "people",
    audience: "member",
    capabilities: [],
    enabled: false,
    version: 2,
  };
  const item = {
    name: "find",
    label: "寻找",
    description: "看看伙伴",
    effect: "read" as const,
    available: false,
  };
  expect(
    choices(config, [
      { ...item, audience: "member" },
      { ...item, audience: "organizer" },
    ]),
  ).toEqual([{ ...item, audience: "member" }]);
  expect(config.capabilities).toEqual([]);
});

it("按会场时区填写，未改的均分边界精确到原毫秒", () => {
  const original = "2027-01-16T01:00:19.314Z";
  expect(timeField(original, "Asia/Shanghai")).toBe("2027-01-16T09:00");
  expect(timeInstant("2027-01-16T09:00", "Asia/Shanghai", original)).toBe(original);
  expect(timeInstant("2027-01-16T09:15", "Asia/Shanghai", original)).toBe(
    "2027-01-16T01:15:00.000Z",
  );
  expect(timeInstant("2027-01-16T09:15", "Asia/Kathmandu")).toBe("2027-01-16T03:30:00.000Z");
  expect(() => timeInstant("2027-03-14T02:20", "America/New_York")).toThrow("不存在");
});

it("允许空档，保留原编号、推荐目标、三步与主按钮，只更新所改的值", () => {
  const fields = initialFields(editable(schedule)!, schedule.time_zone);
  fields[1].until = "2027-01-16T09:30";
  fields[2].headline = "和同伴动手做纸桥";
  const result = scheduleChange(schedule, fields, info, false);
  expect(result.revision).toBe(7);
  expect(result.phases[1].until).toBe("2027-01-16T01:30:00.000Z");
  expect(result.phases[2]).toEqual({
    ...schedule.phases[2],
    guide: { ...schedule.phases[2].guide, headline: fields[2].headline },
  });
  expect(result.phases[3]).toEqual(schedule.phases[3]);
  expect(result).not.toHaveProperty("confirm_upgrade");
});

it.each(["09:30", "12:30", ""])("时间重叠、越过结束、缺少边界都阻止保存 %s", (text) => {
  const fields = initialFields(editable(schedule)!, schedule.time_zone);
  fields[2].until = "2027-01-16T" + text;
  if (!text) fields[2].until = "";
  expect(() => scheduleChange(schedule, fields, info, false)).toThrow();
});

it("旧四段需预览并明确确认升级，不能擅自把晚宴抹掉", () => {
  const legacy = {
    ...schedule,
    legacy: true,
    phases: [phase("dinner", 3)],
    upgrade_preview: editable(schedule)!,
  };
  const fields = initialFields(editable(legacy)!, legacy.time_zone);
  expect(() => scheduleChange(legacy, fields, info, false)).toThrow("确认");
  expect(scheduleChange(legacy, fields, info, true).confirm_upgrade).toBe(true);
  expect(legacy.phases[0].id).toBe("dinner");
});
