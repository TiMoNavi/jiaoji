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
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  stubs.data.clear();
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
