import { createRequire } from "node:module";
import { createElement } from "react";
import type * as ReactServer from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { ApiFailure } from "@jiaoji/api-client";
import {
  DEFAULT_EVENT_SETTINGS,
  EMPTY_EVENT_INFO,
  startingTemplates,
  type EventMember,
  type OwnedEvent,
  type RosterOverview,
} from "@jiaoji/schema";
import { ManageEvent } from "../src/manage";
import type * as Enrollment from "../src/enrollment/members";
import { useRoster, type RosterState } from "../src/roster-data";
import { changesAfter, initialVersion } from "../src/manage/updates";

const next = createRequire(createRequire(import.meta.url).resolve("next/package.json"));
const { renderToStaticMarkup } = next("react-dom/server") as typeof ReactServer;
const stubs = vi.hoisted(() => ({
  data: new Map<string, unknown>(),
  people: [] as EventMember[],
  error: "",
  errorCode: "",
  refresh: vi.fn(),
  deny: vi.fn(),
  load: vi.fn(),
  reload: vi.fn(),
}));

vi.mock("@jiaoji/web-kit/components/flow/workspace-page", () => ({
  useOrganizerMemberCount: vi.fn(),
}));
vi.mock("../src/manage/resources", async (load) => ({
  ...(await load<Record<string, unknown>>()),
  useResource: (path: string) => ({
    data: stubs.data.get(path),
    error: path === "/events/boat/roster" ? stubs.error : undefined,
    errorCode: path === "/events/boat/roster" ? stubs.errorCode : undefined,
    deny: stubs.deny,
    load: stubs.load,
    refresh: path === "/events/boat/roster" ? stubs.refresh : vi.fn(),
  }),
}));
vi.mock("../src/manage/live", async (load) => ({
  ...(await load<Record<string, unknown>>()),
  useOrganizerUpdates: () => ({
    versions: changesAfter(initialVersion, [{ scope: "enrollment" }]),
    status: "live",
    boards: [],
  }),
  useReload: stubs.reload,
}));
vi.mock("../src/enrollment/members", async (load) => {
  const original = await load<typeof Enrollment>();
  return {
    ...original,
    useMemberList: (...args: Parameters<typeof original.useMemberList>) => ({
      ...original.useMemberList(...args),
      items: stubs.people,
    }),
  };
});

const template = startingTemplates[0];
const slot = (hour: number) => new Date(Date.UTC(2027, 0, 3, hour)).toISOString();
const event: OwnedEvent = {
  id: "boat",
  info: { ...EMPTY_EVENT_INFO, title: "纸船工坊", starts_at: slot(1), ends_at: slot(3) },
  status: "published",
  kind: template.kind,
  template_id: template.id,
  code: "MAP234",
  audience: "",
  announcement: "",
  is_owner: true,
  settings: DEFAULT_EVENT_SETTINGS,
  member_count: 0,
  pending_count: 0,
  people_visibility: "members",
  join_policy: "roster",
  registration_paused: false,
  join_deadline: null,
};

const applications = ["AAAA-BBBB-CCCC", "1111-2222-3333"].map((reference, index) => ({
  id: "private-application-" + index,
  claimant: "同名学员",
  submitted_at: slot(index),
  reference,
}));
const roster: RosterOverview = {
  total: 1,
  claimed: 0,
  awaiting: 2,
  methods: ["student"],
  admits: true,
  entries: [
    {
      id: "private-row",
      name: "名单原名",
      student_id: "X2027",
      phone_tail: "3729",
      duties: ["judge"],
      status: "awaiting",
      claimant: null,
      applications,
    },
  ],
};

function page(anchor: string, hour = 0, owned = event, list: RosterOverview | null = roster) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(slot(hour)));
  vi.stubGlobal("window", { location: { hash: "#event-" + anchor } });
  stubs.data.set("/events/boat", owned);
  stubs.data.set("/events/boat/roster", list);
  return renderToStaticMarkup(
    createElement(ManageEvent, { id: owned.id, ActivityManager: () => null }),
  );
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  stubs.data.clear();
  stubs.people = [];
  stubs.error = "";
  stubs.errorCode = "";
});

it("尚无人报名，优先直达名单，入口只报申请份数，报名更新复用一次名单刷新订阅", () => {
  const home = page("overview");
  expect(home).toContain("<h2>2 份名单申请待核对</h2>");
  expect(home).toContain('class="host-primary" href="#event-roster">去核对名单');
  expect(home).not.toContain("已经有 0 人报名");
  expect(home).toContain("<dt>已报名</dt><dd>0</dd>");
  expect(stubs.reload.mock.calls.filter(([, work]) => work === stubs.refresh)).toEqual([
    [1, stubs.refresh],
  ]);
  const people = page("members");
  expect(people).toContain("2 份名单申请待核对 · 名单共 1 人");
  expect(people.indexOf('href="#event-roster"')).toBeLessThan(people.indexOf('id="event-members"'));
  for (const html of [home, people]) {
    expect(html).toContain('aria-label="2 份名单申请待核对"');
    expect(html).not.toMatch(/2 人待审核|同名学员|名单原名|X2027|3729|AAAA-BBBB-CCCC|private-/);
  }
});

it("普通审核与名单核对分开计数，普通审核仍是主操作，报名表保留多选", () => {
  const both = { ...event, join_policy: "approval" as const, pending_count: 1 };
  const home = page("overview", 0, both, { ...roster, admits: false });
  expect(home).toContain('class="host-primary" href="#event-members">去审核');
  expect(home).toContain('class="console-alt" href="#event-roster">另有 2 份名单申请待核对');
  expect(home).toContain('aria-label="1 人待审核"');
  expect(home).toContain('aria-label="2 份名单申请待核对"');
  expect(home).not.toContain("3 人待审核");
  stubs.people.push({
    user_id: "member-one",
    display_name: "报名学员",
    state: "pending",
    role: "member",
    duties: [],
    has_profile: false,
    joined_at: null,
  });
  const people = page("members", 0, both);
  expect(people).toContain('aria-label="全选本栏可操作的人"');
  expect(people).toContain('aria-label="选择报名学员"');
  expect(people).not.toContain("同名学员");
});

it("时间待定仍先核对，当天和结束后保留主按钮，名单记录可以直接看", () => {
  const pending = {
    ...event,
    info: { ...event.info, time_pending: true, starts_at: null, ends_at: null },
  };
  const before = page("overview", 5, pending);
  expect(before).toContain("时间待定");
  expect(before).toContain('class="host-primary" href="#event-roster"');
  const live = page("overview", 1);
  expect(live).toContain('class="host-primary" href="#event-steps"');
  expect(live).toContain('href="#event-roster"');
  const after = page("overview", 3);
  expect(after).toContain('class="host-primary" href="#event-recap"');
  expect(after).toContain("2 份名单申请未核对");
  expect(after).toContain('href="#event-roster"');
});

it("没有待核对、读取失败、取消和撤权均不把旧申请当作待办", () => {
  const empty = page("overview", 0, event, { ...roster, awaiting: 0 });
  expect(empty).toContain('class="host-primary" href="#event-invite"');
  expect(empty).not.toContain("份名单申请");
  for (const anchor of ["overview", "members", "roster"]) {
    const cancelled = page(anchor, 0, { ...event, status: "cancelled" });
    expect(cancelled).not.toMatch(/名单申请|去核对名单|同名学员|X2027|是本人/);
    const admin = { ...event, is_owner: false };
    stubs.error = "读取失败";
    expect(page(anchor, 0, admin)).toContain("重试读取名单");
    const denied = page(anchor, 0, admin, null);
    expect(denied).not.toMatch(/2 份|同名学员|X2027|是本人/);
    stubs.error = "";
  }
});

it.each(["gone", "forbidden", "unauthorized", "not_found"])(
  "名单不可再读时说明原因，不留重试和导入入口 %s",
  (code) => {
    stubs.errorCode = code;
    stubs.error = code === "gone" ? "本场已结束满 30 天，名单和报名资料已到期" : "无权读取名单";
    for (const anchor of ["overview", "members", "roster"]) {
      const html = page(anchor, 3, event, null);
      expect(html).toContain(stubs.error);
      expect(html).not.toMatch(/重试读取名单|导入与核对名单|选择名单文件|同名学员|去核对名单/);
    }
  },
);

it("重试在成功前保留读取错误，写入遇撤权先撤下旧数据再补读", async () => {
  let state: RosterState;
  function Probe() {
    state = useRoster(event.id);
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  expect(state!.retry).toBe(stubs.refresh);
  await state!.run(() => Promise.reject(new ApiFailure("forbidden", "权限变化")));
  expect(stubs.deny).toHaveBeenCalledWith("权限变化");
  expect(stubs.deny).toHaveBeenCalledBefore(stubs.load);
});

it("同一行的两份申请各有自己的核对号和按钮，优先于导入，没有成批确认身份", () => {
  const html = page("roster");
  expect(html).toContain('aria-label="名单核对申请"');
  expect(html).toContain('<th scope="row">名单原名</th>');
  expect(html).toContain("学号 X2027");
  expect(html).toContain("尾号 3729");
  expect(html).toContain("名单标记“评委”");
  for (const application of applications) {
    expect(html).toContain('aria-label="同名学员，核对号 ' + application.reference + '"');
    expect(html).not.toContain(application.id);
  }
  expect(html.indexOf("是本人")).toBeLessThan(html.indexOf("选择名单文件"));
  expect(html.match(/>是本人<\/button>/g)).toHaveLength(2);
  expect(html.match(/>不是<\/button>/g)).toHaveLength(2);
  expect(html).not.toMatch(/type="checkbox"|全部通过/);
});

it("全部处理后恢复邀请，名单入口仍在，已认领明细不重复显示身份操作", () => {
  const entry = {
    ...roster.entries[0],
    status: "claimed" as const,
    claimant: "同名学员",
    applications: [],
  };
  const done = { ...roster, claimed: 1, awaiting: 0, entries: [entry] };
  const people = page("members", 0, event, done);
  expect(people).toContain("导入与核对名单 · 1 人");
  expect(people).not.toContain("份名单申请");
  const html = page("roster", 0, event, done);
  expect(html).toContain('aria-label="名单明细"');
  expect(html).toContain("已认领：同名学员");
  expect(html).not.toMatch(/待核对|是本人|核对号|AAAA-BBBB-CCCC/);
});

it("旧行号不能代替申请编号，结束后或停用学号时只能拒绝，读失败不能按旧数据确认", () => {
  const row = roster.entries[0];
  const invalid = { ...row, applications: [{ ...applications[0], id: row.id }] };
  const stale = page("roster", 0, event, { ...roster, entries: [invalid] });
  expect(stale).toContain("缺少申请编号");
  expect(stale).not.toMatch(/是本人|同名学员/);
  const ended = page("roster", 3);
  expect(ended).toContain("活动已结束，不能再确认身份");
  for (const html of [ended, page("roster", 0, event, { ...roster, methods: ["student_code"] })]) {
    expect(html.match(/disabled="">是本人/g)).toHaveLength(2);
    expect(html).not.toContain('disabled="">不是');
  }
  stubs.error = "读取超时";
  const failed = page("roster");
  expect(failed.match(/disabled="">是本人/g)).toHaveLength(2);
  expect(failed.match(/disabled="">不是/g)).toHaveLength(2);
});
