import { createRequire } from "node:module";
import { createElement } from "react";
import type * as ReactServer from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import {
  DEFAULT_EVENT_SETTINGS,
  EMPTY_EVENT_INFO,
  startingTemplates,
  type OwnedEvent,
  type PhaseSchedule,
} from "@jiaoji/schema";
import { ManageEvent } from "../src/manage";
import * as fields from "../src/manage/field-model";
import { destination, following, positionConsole, tabs } from "../src/manage/navigation";
import { projection } from "../src/manage/sign-in";

const next = createRequire(createRequire(import.meta.url).resolve("next/package.json"));
const { renderToStaticMarkup } = next("react-dom/server") as typeof ReactServer;
const stubs = vi.hoisted(() => ({
  data: new Map<string, unknown>(),
  report: vi.fn(),
  reload: vi.fn(),
  refreshSetup: vi.fn(),
}));

vi.mock("@jiaoji/web-kit/components/flow/workspace-page", () => ({
  useOrganizerMemberCount: stubs.report,
}));
vi.mock("../src/manage/resources", async (load) => ({
  ...(await load<Record<string, unknown>>()),
  useResource: (path: string) => ({
    data: stubs.data.get(path),
    refresh: path === "/events/paper/setup" ? stubs.refreshSetup : vi.fn(),
  }),
}));
vi.mock("../src/manage/live", async (load) => ({
  ...(await load<Record<string, unknown>>()),
  useOrganizerUpdates: () => ({
    versions: { event: 0, activity: 0, enrollment: 1, assistant: 0, notification: 0 },
    status: "live",
    boards: [],
  }),
  useReload: stubs.reload,
}));

const template = startingTemplates.find((item) => item.creation?.competition)!;
const slot = (hour: number) => new Date(Date.UTC(2027, 0, 2, hour)).toISOString();
const event: OwnedEvent = {
  id: "paper",
  info: {
    ...EMPTY_EVENT_INFO,
    title: "纸船公开赛",
    competition_entry: "individual",
    starts_at: slot(1),
    ends_at: slot(3),
  },
  status: "published",
  kind: template.kind,
  template_id: template.id,
  code: "MAP234",
  audience: "",
  announcement: "",
  is_owner: true,
  settings: DEFAULT_EVENT_SETTINGS,
  member_count: 6,
  pending_count: 2,
  people_visibility: "members",
  join_policy: "approval",
  registration_paused: false,
  join_deadline: null,
};

const schedule: PhaseSchedule = {
  event_id: event.id,
  template_id: template.id,
  time_zone: "Asia/Shanghai",
  revision: 1,
  profile_version: 1,
  ended: false,
  in_gap: false,
  legacy: false,
  current_phase: "read",
  manual_phase: null,
  next_at: null,
  phases: [
    { id: "join", period: "before", label: "报名", goal: "认识大家" },
    { id: "read", period: "live", label: "阅读", goal: "读图纸", starts_at: slot(1) },
    { id: "fold", period: "live", label: "折叠", goal: "做船", starts_at: slot(2) },
    { id: "share", period: "after", label: "回顾", goal: "看照片" },
  ],
};

function page(hash: string, hour: number, plan = schedule, owned = event) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(slot(hour)));
  vi.stubGlobal("window", { location: { hash } });
  stubs.data.set("/events/paper", owned);
  stubs.data.set("/events/paper/phases", plan);
  const props = { id: owned.id, ActivityManager: () => createElement("section", null, "板块列表") };
  return renderToStaticMarkup(createElement(ManageEvent, props));
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  stubs.data.clear();
});

function editPage(owned: OwnedEvent, field: fields.Field, inputs: Partial<fields.EditState>) {
  const form = { ...fields.editFields(owned), ...inputs };
  vi.spyOn(fields, "editFields").mockReturnValueOnce(form);
  return page("#event-change-" + field, 1, schedule, owned).split("<dialog")[1];
}

it("开场后改成待定，已无人报名但有候补时，预告和按钮都算上递补并保留确认框", () => {
  const owned = {
    ...event,
    member_count: 0,
    waitlisted_count: 3,
    info: { ...event.info, capacity: 1 },
  };
  const html = editPage(owned, "time", { time_pending: true });
  expect(html).toContain("当前已报名 0 人");
  expect(html).toContain("原候补按顺序优先递补，最多 1 人");
  expect(html).toContain("仅发站内通知，不发短信或微信");
  expect(html).toContain("我确认更改时间安排");
  expect(html).toContain(">保存并通知最多 1 人</button>");
  expect(html).not.toContain("通知 0 人");
});

it("开放报名会处理原申请，满员时入候补也发结果。确认框跟随当前申请数", () => {
  const html = editPage({ ...event, info: { ...event.info, capacity: 6 } }, "join_policy", {
    join_policy: "open",
  });
  expect(html).toContain("目前没有空位");
  expect(html).toContain("满额后转入候补的人也会收到通知");
  expect(html).toContain("我确认改为谁都能来，并自动处理现有的 2 份申请");
  expect(html).toContain(">保存并通知最多 2 人</button>");
  expect(html).toMatch(/type="checkbox" required/);
});

it("名单已有三人时首页不显示 3 / 2，普通报名暂停或截止都不影响核对", () => {
  const roster: OwnedEvent = {
    ...event,
    join_policy: "roster",
    member_count: 3,
    pending_count: 0,
    registration_paused: true,
    join_deadline: slot(-1),
    info: { ...event.info, capacity: 2 },
  };
  const home = page("#event-overview", 0, schedule, roster);
  expect(home).toContain("已报名</dt><dd>3</dd>");
  expect(home).toContain("不受人数限制");
  expect(home).not.toMatch(/普通报名已暂停|报名已截止|名额已满|排候补/);
  expect(fields.settingValue("registration_paused", roster)).toBe("普通报名已截止，名单仍可核对");
  const open = page("#event-overview", 0, schedule, { ...roster, join_policy: "open" });
  expect(open).toContain("已报名</dt><dd>3<span> / 2</span>");
  expect(open).toContain("报名已截止");
});

it("审核场次满员后仍可申请，审核通过时才判断是否候补", () => {
  const owned = { ...event, pending_count: 0, info: { ...event.info, capacity: 6 } };
  const home = page("#event-overview", 0, schedule, owned);
  expect(home).toContain("名额已满，仍可申请。审核通过时满员可候补。");
  expect(home).not.toContain("后来的人会排候补");
});

it("只限名单时编辑普通报名上限，保留名额与候补设置，增额不预告给名单递补", () => {
  const roster: OwnedEvent = {
    ...event,
    join_policy: "roster",
    waitlisted_count: 4,
    pending_count: 0,
    info: { ...event.info, capacity: 2, waitlist_enabled: true },
  };
  const html = editPage(roster, "capacity", { capacity: "10" });
  expect(html).toContain("名单直通不限人数");
  expect(html).toContain("普通报名人数上限");
  expect(html).toContain("普通报名满了排候补");
  expect(html).toMatch(/type="checkbox" checked/);
  expect(html).not.toMatch(/递补|保存并通知/);
});

it.each(["open", "roster"] as const)(
  "改人数时别人切到 %s，人数说明和通知都按最新规则",
  (join_policy) => {
    const owned: OwnedEvent = {
      ...event,
      join_policy,
      waitlisted_count: 3,
      pending_count: 0,
      info: { ...event.info, capacity: 6, starts_at: null, ends_at: null, time_pending: true },
    };
    const html = editPage(owned, "capacity", {
      capacity: "7",
      join_policy: join_policy === "open" ? "roster" : "open",
    });
    expect(html.includes("普通报名人数上限")).toBe(join_policy === "roster");
    expect(html.includes("保存并通知最多 1 人")).toBe(join_policy === "open");
  },
);

it("名单已经就绪但仍有候补时，切换前先去报名的人处理，清空后才可选择只限名单", () => {
  stubs.data.set("/events/paper/roster", { total: 3, admits: true, methods: ["phone"] });
  const owned = { ...event, pending_count: 0, waitlisted_count: 2 };
  const blocked = editPage(owned, "join_policy", {});
  expect(blocked).toContain("请先处理 2 位候补，再切换到“只限名单”");
  expect(blocked).toContain('href="#event-members">查看报名的人');
  expect(blocked).toMatch(/type="radio" disabled/);
  const ready = editPage({ ...owned, waitlisted_count: 0 }, "join_policy", {});
  expect(ready).not.toContain("再切换到“只限名单”");
  expect(ready).not.toMatch(/type="radio" disabled/);
});

it("当天保留就地切换，完整手动列表与自动切换收进折叠栏，编辑链接仍可直接打开", () => {
  const html = page("#event-timeline", 1);
  const [preview, options] = html.split("<details><summary>手动切换</summary>");
  expect(preview).toContain('href="#event-steps">编辑活动步骤');
  expect(preview).toContain('aria-current="step"');
  expect(preview.match(/切到这里/g)).toHaveLength(1);
  expect(options).toContain('aria-label="指定活动步骤"');
  for (const step of schedule.phases) expect(options).toContain('value="' + step.id + '"');
  expect(options).toContain("停在当前步骤");
  expect(options.indexOf("板块列表")).toBeGreaterThan(options.indexOf("</details>"));
  expect(page("#event-timeline", 1, { ...schedule, manual_phase: "read" })).toContain("恢复自动");
});

it("报名中可手动调整，时间待定、旧安排、结束与取消时不显示无效切换", () => {
  const before = page("#event-timeline", 0);
  expect(before).toContain("指定活动步骤");
  expect(before).not.toContain("切到这里");
  const pending = {
    ...event,
    info: { ...event.info, time_pending: true, starts_at: null, ends_at: null },
  };
  const pendingPage = page("#event-timeline", 1, schedule, pending);
  expect(pendingPage).toContain("时间待定");
  expect(pendingPage).not.toContain("指定活动步骤");
  const old = page("#event-timeline", 1, { ...schedule, legacy: true });
  expect(old).toContain("查看原步骤和升级预览");
  expect(old).not.toContain("指定活动步骤");
  const ended = page("#event-timeline", 3);
  expect(ended).toContain("查看步骤详情");
  expect(ended).not.toContain("指定活动步骤");
  expect(page("#event-timeline", 1, schedule, { ...event, status: "cancelled" })).not.toContain(
    "板块列表",
  );
});

it.each(["#event-timeline", "#event-steps"])("%s 提前结束后区分原定步骤与实际结束时间", (hash) => {
  const owned = { ...event, info: { ...event.info, ends_at: "2027-01-02T01:15:00Z" } };
  const html = page(hash, 2, { ...schedule, ended: true }, owned);
  expect(html).toContain("原定安排");
  expect(html).toContain("实际于 01-02 09:15 结束");
  expect(html).toContain("01-02 10:00 起");
  expect(html).not.toMatch(/当天怎么走|活动记录|指定活动步骤|aria-current="step"|>当前</);
});

it("会后步骤仍可标为当前，结束时间与原定步骤按同一活动时区显示", () => {
  const plan = { ...schedule, time_zone: "UTC", ended: true, current_phase: "share" };
  const html = page("#event-steps", 3, plan);
  expect(html).toContain("实际于 01-02 03:00 结束");
  expect(html).toContain("01-02 02:00 起");
  expect(html).toContain('aria-current="step"><span>当前</span><b>回顾</b>');
  const gap = page("#event-steps", 3, { ...plan, in_gap: true });
  expect(gap).not.toContain('aria-current="step"');
});

it.each(["#event-timeline", "#event-steps"])("%s 手动场次只显示已知的实际结束时刻", (hash) => {
  const manual = {
    ...event,
    info: { ...event.info, untimed: true, starts_at: null, ends_at: null },
  };
  const plan: PhaseSchedule = {
    ...schedule,
    phases: [{ id: "read", period: "live", label: "阅读", goal: "读图纸" }],
  };
  expect(page(hash, 2, plan, manual)).not.toContain("原定安排");
  const ended = { ...plan, ended: true };
  const closed = { ...manual, info: { ...manual.info, ends_at: slot(2) } };
  expect(page(hash, 2, ended, closed)).toContain("实际于 01-02 10:00 结束");
  for (const owned of [event, manual]) {
    const html = page(hash, 2, ended, owned);
    expect(html).toContain("原定安排");
    expect(html).toContain("活动已结束");
    expect(html).not.toContain("实际于");
  }
  const cancelled = page(hash, 2, ended, { ...closed, status: "cancelled" });
  expect(cancelled).not.toMatch(/原定安排|实际于/);
});

it("管理页传入当前场次与阶段，成员变化与其他变更共用一次配置刷新订阅", () => {
  page("#event-overview", 0);
  expect(stubs.report).toHaveBeenLastCalledWith(event.id, event.member_count, event, "未开始");
  expect(stubs.reload.mock.calls.filter(([, work]) => work === stubs.refreshSetup)).toEqual([
    [1, stubs.refreshSetup],
  ]);
  page("#event-timeline", 1);
  expect(stubs.report).toHaveBeenLastCalledWith(event.id, event.member_count, event, "进行中");
  page("#event-edit", 3);
  expect(stubs.report).toHaveBeenLastCalledWith(event.id, event.member_count, event, "已结束");
});

it("参赛方式保留原锚点和只读说明，投屏只给签到码页面", () => {
  const html = page("#event-change-competition_entry", 0);
  expect(html).toContain('id="event-change-competition_entry"');
  expect(html).toContain("创建时的选择已固定");
  expect(html).toContain('href="#event-activities"');
  expect(html).not.toContain('class="console-sheet"');
  expect(projection(event, "entry")).toBe("/organizer/paper/checkin/entry?code=MAP234");
});

it("名单记住从设置或草稿首页打开，原链接直达仍返回报名的人", () => {
  const address = "#event-roster";
  for (const tab of ["settings", "home"] as const) {
    const link = following(destination("#event-" + tabs[tab].anchor), address);
    expect(link.returnTab).toBe(tab);
    expect(following(link, address)).toBe(link);
    const people = following(link, "#event-members");
    expect(people.returnTab).toBeUndefined();
    expect(following(people, address, tab)).toEqual(link);
    expect(following(link, address, "people")).toEqual(destination(address));
  }
  expect(page(address, 0)).toContain('href="#event-members">← 返回报名的人');
});

it("跨栏打开详情、连续打开弹窗时返回发起栏，转去板块列表后按新栏处理", () => {
  const home = destination("#event-overview");
  const settings = destination("#event-edit");
  for (const key of ["report", "moderation", "steps", "entries"]) {
    expect(following(home, "#event-" + key).returnTab).toBe("home");
  }
  const invite = following(settings, "#event-invite");
  expect(invite.returnTab).toBe("settings");
  expect(following(invite, "#event-poster")).toEqual(destination("#event-poster"));
  expect(following(following(home, "#event-invite"), "#event-poster").returnTab).toBe("home");
  const boards = following(invite, "#event-activity-score");
  expect(boards.returnTab).toBeUndefined();
  expect(following(boards, "#event-entries")).toEqual(destination("#event-entries"));
});

it("四栏、详情和旧链接只定位到所选内容，关闭弹窗时仍能保留原阅读位置", () => {
  const body = { scrollTop: 800, contains: () => true };
  let detail = false;
  const target = {
    scrollIntoView: vi.fn(),
    closest: (selector: string) => detail && selector === ".console-detail",
  };
  const querySelector = (selector: string) => (selector === ".console-body" ? body : null);
  vi.stubGlobal("document", { querySelector, getElementById: () => target });
  for (const { anchor } of Object.values(tabs)) {
    body.scrollTop = 800;
    positionConsole(destination("#event-" + anchor));
    expect(body.scrollTop).toBe(0);
  }
  body.scrollTop = 480;
  positionConsole({ ...destination("#event-edit"), preserve: true });
  expect(body.scrollTop).toBe(480);
  detail = true;
  positionConsole(destination("#event-report"));
  expect(body.scrollTop).toBe(0);
  expect(target.scrollIntoView).not.toHaveBeenCalled();
  detail = false;
  positionConsole(destination("#event-activity-entry"));
  expect(target.scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "instant" });
});
