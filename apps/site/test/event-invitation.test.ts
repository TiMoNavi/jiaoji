import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import {
  EMPTY_EVENT_INFO,
  resolveEventSettings,
  type EventSummary,
  type PublicEvent,
} from "@jiaoji/schema";
import { Leave } from "../../../packages/features/event/src/enrollment/details";
import { WaitingAnswers } from "../../../packages/features/event/src/enrollment/pending";
import { EventHome } from "../app/(product)/e/[code]/home";
import { Group } from "../../../packages/features/event/src/event-rail";

vi.mock("../../../packages/features/event/src/member/news/participation", () => ({
  ParticipationNews: ({ eventId, eventHref }: { eventId: string; eventHref?: string }) =>
    createElement("button", { "data-notice": eventId, "data-href": eventHref }, "本人通知"),
}));

const eventId = randomUUID();
const event: PublicEvent = {
  code: "MAP234",
  status: "published",
  join_policy: "open",
  people_visibility: "members",
  registration: "open",
  settings: resolveEventSettings(null),
  info: { ...EMPTY_EVENT_INFO, title: "纸桥展", location: "一楼大厅", time_pending: true },
  announcement: "由东门入场",
  full: false,
  join_deadline: null,
  viewer: null,
};
const url = "https://site.invalid/e/" + event.code;
const render = (change: Partial<PublicEvent>, ended = false) =>
  renderToStaticMarkup(createElement(EventHome, { event: { ...event, ...change }, url, ended }));

it.each([
  ["open", "谁都能来", "报名"],
  ["approval", "我来审核", "申请参加"],
  ["roster", "只限名单", "核对名单并报名"],
] as const)("邀请 %s 明确谁能来和操作，不为选填介绍留空栏", (join_policy, option, button) => {
  const html = render({ join_policy });
  expect(html).toContain("谁能来");
  expect(html).toContain(option);
  expect(html).toContain(">" + button + "</button>");
  expect(html).toContain("时间待定");
  expect(html).toContain("报名中");
  expect(html).not.toMatch(/进行中|报名方式|活动简介/);
});

it("手动推进活动按进行中显示", () => {
  const html = render({ info: { ...event.info, time_pending: false, untimed: true } });
  expect(html).toContain("进行中");
  expect(html).toContain("主办方手动推进");
});

it.each(["pending", "waitlisted"] as const)("%s 可查进度但不能入场", (state) => {
  const viewer = { state, role: "member" as const, duties: [], event_id: null };
  const html = render({ viewer });
  expect(html).toContain(state === "pending" ? "待审核" : "候补中");
  expect(html).not.toMatch(/进入活动|管理活动|现场<\/button>/);
});

it("取消页面不再带出现场和邀请，匿名不能看到取消原因或通知", () => {
  const cancelled = {
    status: "cancelled" as const,
    cancellation: { at: "2031-02-10T02:00:00.000Z", reason: "请按原渠道退款" },
  };
  const visitor = render(cancelled);
  expect(visitor).toContain("活动已取消");
  expect(visitor).not.toMatch(/退款|本人通知|名单|东门|一楼大厅|报名|海报|签到|找人/);
  for (const state of ["active", "pending", "waitlisted"] as const) {
    const viewer = {
      state,
      role: "member" as const,
      duties: [],
      event_id: state === "active" ? eventId : null,
    };
    const html = render({ ...cancelled, viewer });
    expect(html).toContain("原渠道退款");
    expect(html.includes("本人通知")).toBe(state === "active");
    expect(html).not.toMatch(/报名|签到|找人|现场|东门|一楼大厅/);
  }
});

const item: EventSummary = {
  id: eventId,
  title: event.info.title,
  code: event.code,
  role: "member",
  state: "active",
  status: "published",
  location: event.info.location,
  starts_at: null,
  ends_at: null,
  member_count: 12,
};
const card = (change: Partial<EventSummary>) =>
  renderToStaticMarkup(
    createElement(Group, {
      items: [{ ...item, ...change }],
      infos: {},
      title: "我的活动",
      origin: "https://site.invalid",
    }),
  );

it.each(["pending", "waitlisted"] as const)(
  "列表 %s 通知按钮独立于邀请链接，可按本人场次定位",
  (state) => {
    const html = card({ state });
    expect(html).toContain('id="event-' + item.id + '"');
    expect(html).toContain("查看进度");
    expect(html.indexOf("本人通知")).toBeGreaterThan(html.indexOf("</a>"));
    expect(html).not.toMatch(/进入活动|data-href/);
  },
);

it.each(["pending", "waitlisted"] as const)("%s 结束后只查看活动，不再等待处理", (state) => {
  const viewer = { state, role: "member" as const, duties: [], event_id: null };
  const invitation = render({ viewer }, true);
  expect(invitation).toContain("活动已结束");
  const past = card({ state, ends_at: "2001-01-10T00:00:00.000Z" });
  expect(past).toContain("已结束");
  expect(past).toContain("查看活动");
  expect(invitation + past).not.toMatch(/待审核|候补中|查看申请|查看进度|报名中/);
});

it.each(["organizer", "member"] as const)(
  "取消后 %s 保留本人通知入口，管理列表能去导出",
  (role) => {
    const html = card({ role, status: "cancelled" });
    expect(html).toContain("已取消");
    expect(html).toContain('data-href="/e/' + item.code + '"');
    expect(html).toContain(
      role === "organizer" ? "/organizer/" + item.id + "#event-report" : "查看取消说明",
    );
    expect(html).not.toMatch(/进入活动|还没发布|人已报名|mv-poster-skel/);
  },
);

it("报名中保留当前可用的活动链接", () => {
  const html = card({ time_pending: true });
  expect(html).toContain("报名中");
  expect(html).toContain('href="/e/' + item.code + '"');
  expect(html).not.toContain("本人通知");
});

it.each([true, false])("候补 %s 可读旧版、补填新版，已交的版本不能修改", (waitlisted) => {
  const participant = { eventId, code: event.code };
  const props = { participant, waitlisted, fill: vi.fn(), busy: false };
  const question = {
    id: "arrival",
    kind: "short_text" as const,
    label: "预计几点到",
    required: true,
    active: true,
  };
  const mine = {
    enabled: true as const,
    complete: false,
    form: { event_id: eventId, enabled: true, version: 2, questions: [question] },
    sheet: null,
    prefill: [],
    submitted_versions: [1],
  };
  const missing = renderToStaticMarkup(createElement(WaitingAnswers, { ...props, mine }));
  expect(missing).toContain("过往答卷");
  expect(missing).toContain("补填报名题");
  expect(missing).toContain(waitlisted ? "补上名额" : "主办方审核");
  const sheet = {
    status: "submitted" as const,
    answers: [{ question_id: question.id, value: "九点" }],
  };
  const done = renderToStaticMarkup(
    createElement(WaitingAnswers, {
      ...props,
      mine: { ...mine, sheet, complete: true },
    }),
  );
  expect(done).toContain("九点");
  expect(done).not.toMatch(/补填报名题|修改答卷/);
});

it.each([true, false])("候补 %s 可自行退出，待审核可撤回申请", (waitlisted) => {
  const button = renderToStaticMarkup(
    createElement(Leave, {
      eventId,
      waitlisted,
      pending: true,
      busy: false,
      setBusy: vi.fn(),
      onLeave: vi.fn(),
    }),
  );
  expect(button).toContain(waitlisted ? "退出候补" : "撤回申请");
});
