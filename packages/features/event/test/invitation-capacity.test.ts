import { createRequire } from "node:module";
import { createElement } from "react";
import type * as ReactServer from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import {
  joinOptions,
  type EventSummary,
  type JoinPolicy,
  type MemberState,
  type OwnedEvent,
  type PublicEvent,
} from "@jiaoji/schema";
import * as kit from "@jiaoji/web-kit/poster";
import * as copy from "@jiaoji/web-kit/event/copy-button";
import { Capacity } from "../src/create-event/fields";
import { ReadOnlyInvitation } from "../src/create-event/invitation-preview";
import { eventInfo } from "../src/create-event/model";
import { previewRows } from "../src/create-event/preview";
import { publishEvent } from "../src/create-event/publish";
import { invitation, Success } from "../src/create-event/success";
import { nextEventBoundary } from "../src/event-clock";
import { EventHome } from "../src/event-home";
import { Group } from "../src/event-rail";
import { JoinButton } from "../src/join-button";
import { readPoster } from "../src/list-data";
import { action, example, install, target } from "./create-publish-fixture";

const next = createRequire(createRequire(import.meta.url).resolve("next/package.json"));
const { renderToStaticMarkup } = next("react-dom/server") as typeof ReactServer;
const origin = "https://paper.invalid";
const link = origin + "/e/MAP234";
const deadline = "2027-01-10T10:00:00Z";
const boundary = Date.parse(deadline);

afterEach(() => vi.restoreAllMocks());

function published(join: JoinPolicy): OwnedEvent {
  const { state } = install({ ...example(join), capacity: "2" });
  return { ...state.event, status: "published", code: "MAP234" };
}

function guest(host: OwnedEvent): PublicEvent {
  return {
    status: host.status,
    code: host.code!,
    join_policy: host.join_policy,
    registration: "closed",
    join_deadline: deadline,
    full: true,
    viewer: null,
    announcement: "",
    people_visibility: "organizer",
    info: host.info,
    settings: host.settings,
  };
}

function joinControls(event: PublicEvent, state: MemberState | null, ended = false) {
  const viewer = { role: null, state, event_id: null, duties: [] };
  return renderToStaticMarkup(createElement(JoinButton, { event: { ...event, viewer }, ended }));
}

it("普通报名满员且不接收新候补时，按钮旁说明下一步，不覆盖已有进度和名单核验", () => {
  const host = published("approval");
  const event: PublicEvent = {
    ...guest(host),
    registration: "open",
    info: { ...host.info, waitlist_enabled: false },
  };
  for (const state of [null, "left"] as const) {
    const full = joinControls(event, state);
    expect(full).toMatch(/名额已满.*稍后再查看名额.*联系主办方/);
    expect(full).not.toContain("重新申请");
  }
  for (const state of ["pending", "waitlisted", "active", "removed"] as const)
    expect(joinControls(event, state)).not.toContain("稍后再查看名额");
  expect(joinControls(event, "removed")).toContain("联系主办方恢复入场资格");
  expect(joinControls({ ...event, join_policy: "roster" }, "left")).toBe("");
});

it("重新申请时不推断离开原因，按现在的报名方式提示，报名关闭后不再引导提交", () => {
  const event: PublicEvent = { ...guest(published("approval")), registration: "open" };
  expect(joinControls(event, "left")).toMatch(/申请参加.*未通过.*撤回.*退出.*重新申请/);
  expect(joinControls(event, null)).not.toContain("重新申请");
  const open = { ...event, join_policy: "open" as const };
  expect(joinControls(open, "left")).toContain("重新报名排候补");
  expect(joinControls({ ...open, full: false }, "left")).not.toMatch(/未通过|排候补/);
  for (const registration of ["paused", "closed"] as const)
    expect(joinControls({ ...event, registration }, "left")).not.toContain("重新申请");
  expect(joinControls(event, "left", true)).not.toContain("重新申请");
  expect(joinControls({ ...event, status: "cancelled" }, "left")).toBe("");
});

it.each([true, false])("发布前说明名单不受限制，改回普通报名保留人数与候补 %s", (wait) => {
  const form = { ...example("roster"), capacity: "2", wait };
  const html = renderToStaticMarkup(createElement(Capacity, { form, edit: vi.fn() }));
  expect(html).toContain("普通报名人数上限");
  expect(html).toContain("名单不受人数限制");
  expect(previewRows(form)).toContainEqual(["capacity", "人数", "名单不受人数限制"]);
  const open = { ...form, join: "open" as const };
  expect(eventInfo(open)).toMatchObject({ capacity: 2, waitlist_enabled: wait });
  expect(previewRows(open)).toContainEqual([
    "capacity",
    "人数",
    wait ? "最多 2 人，可候补" : "最多 2 人",
  ]);
});

it("名单发布成功、访客页、只读预览、导出图源不展示普通名额和私人资料", () => {
  vi.stubGlobal("window", { location: { origin } });
  const dialogs = vi.spyOn(kit, "PosterDialog");
  const host = { ...published("roster"), member_count: 3, audience: "内部备注" };
  const event = guest(host);
  const views = [
    createElement(Success, { event: host }),
    createElement(EventHome, { event, url: link, ended: false, activityPanel: null }),
    createElement(ReadOnlyInvitation, { event, url: link }),
  ];
  for (const view of views) {
    const html = renderToStaticMarkup(view);
    expect(html).toContain("核对名单并报名");
    expect(html).toContain("邀请码");
    expect(html).not.toMatch(/限 2 人|名额已满|排候补|内部备注|木叶|AB0021/);
  }
  expect(dialogs).toHaveBeenCalledTimes(2);
  for (const [props] of dialogs.mock.calls) {
    expect(props.source?.values.details).toBe("邀请码");
    expect(props.source?.links.invite).toBe(link);
    expect(JSON.stringify(props.source)).not.toMatch(/内部备注|木叶|AB0021/);
  }
});

it("活动列表读取公开海报后也保留谁能来", async () => {
  const host = published("roster");
  const item: EventSummary = {
    id: host.id,
    title: host.info.title,
    role: "member",
    state: "active",
    status: "published",
    code: host.code,
    member_count: 3,
    location: host.info.location,
    starts_at: null,
    ends_at: null,
    time_pending: true,
  };
  vi.stubGlobal("fetch", async () => Response.json(guest(host)));
  const info = await readPoster(item, new AbortController().signal);
  expect(info?.capacity).toBe(2);
  const infos = { [item.id]: info! };
  const html = renderToStaticMarkup(
    createElement(Group, { title: "报名中", items: [item], infos, origin }),
  );
  expect(html).toContain("3 人已报名");
  expect(html).toContain("邀请码");
  expect(html).not.toContain("限 2 人");
});

it.each(["open", "approval"] as const)(
  "时间待定的 %s 按截止时刻切换群消息，截止优先于暂停",
  (join) => {
    const event = { ...published(join), join_deadline: deadline };
    const before = invitation(event, link, boundary - 1);
    expect(before).toContain("时间待定");
    expect(before).toContain("点这里" + joinOptions[join].button + "：" + link);
    for (const registration_paused of [false, true]) {
      const message = invitation({ ...event, registration_paused }, link, boundary);
      expect(message).toContain("报名已截止，查看活动：" + link);
      expect(message).not.toMatch(/点这里|候补|暂停/);
    }
  },
);

it.each(["open", "approval"] as const)(
  "%s 满员关闭候补只给查看链接，开放候补沿用访客按钮",
  (join) => {
    const event = { ...published(join), member_count: 2 };
    const closed = { ...event, info: { ...event.info, waitlist_enabled: false } };
    const message = invitation(closed, link);
    expect(message).toContain("名额已满，查看活动：" + link);
    expect(message).not.toMatch(/点这里|候补/);
    const accepted = invitation(event, link);
    expect(accepted).toContain(join === "open" ? "点这里排候补" : "点这里申请参加");
    expect(accepted).toContain("候补");
    expect(accepted).toContain("限 2 人");
  },
);

it("只限名单允许超过名额和普通截止，活动结束或取消后不再邀请报名", () => {
  const host = published("roster");
  const event = {
    ...host,
    registration_paused: true,
    join_deadline: deadline,
    member_count: 3,
    info: { ...host.info, waitlist_enabled: false },
  };
  const message = invitation(event, link, boundary);
  expect(message).toContain("点这里核对名单并报名：" + link);
  expect(message).not.toMatch(/限 2 人|暂停|截止|候补|已满/);
  const info = {
    ...event.info,
    time_pending: false,
    starts_at: "2027-01-10T09:00:00Z",
    ends_at: deadline,
  };
  expect(invitation({ ...event, info }, link, boundary)).toContain("活动已结束，查看活动：" + link);
  expect(invitation({ ...event, status: "cancelled" }, link)).toContain(
    "活动已取消，查看活动：" + link,
  );
});

it("发布后核对期间有人报满，成功页使用最后一次核实的人数", async () => {
  const form = { ...example("open"), capacity: "2", wait: false };
  const mock = install(form, (call, { state }) => {
    if (call.path === target && state.event.status === "published")
      return { ...state.event, member_count: 2 };
  });
  const result = await publishEvent(form, action());
  expect(result.member_count).toBe(2);
  expect(invitation(result, link)).toContain("名额已满，查看活动");
  expect(mock.calls.filter(({ path }) => path.endsWith("/publish"))).toHaveLength(1);
});

it.each([
  ["报名暂停中", { registration_paused: true }],
  ["报名已截止", { join_deadline: deadline }],
  ["名额已满", { member_count: 2 }],
] as const)("发布成功但%s，顶部提示和复制按钮都改为分享查看链接", (label, change) => {
  vi.stubGlobal("window", { location: { origin } });
  vi.spyOn(Date, "now").mockReturnValue(boundary);
  const buttons = vi.spyOn(copy, "CopyButton");
  const host = published("approval");
  const event = { ...host, ...change, info: { ...host.info, waitlist_enabled: false } };
  const html = renderToStaticMarkup(createElement(Success, { event }));
  expect(html).toContain(label + "，可以分享链接查看活动信息");
  expect(html).not.toMatch(/把它发出去|点这里|排候补/);
  const value = buttons.mock.calls.at(-1)?.[0].value;
  expect(value).toContain(label + "，查看活动：" + link);
  expect(html).toContain(value);
});

it("成功页和后台共用开场、截止、结束三个时刻，到点重算复制内容", () => {
  vi.stubGlobal("window", { location: { origin } });
  const now = vi.spyOn(Date, "now");
  const buttons = vi.spyOn(copy, "CopyButton");
  const host = published("open");
  const starts_at = new Date(boundary - 1000).toISOString();
  const ends_at = new Date(boundary + 1000).toISOString();
  const info = { ...host.info, time_pending: false, starts_at, ends_at };
  const event = { ...host, join_deadline: deadline, info };
  const times = [boundary - 2000, boundary - 1000, boundary, boundary + 1000];
  const labels = ["点这里报名", "点这里报名", "报名已截止，查看活动", "活动已结束，查看活动"];
  for (const [index, time] of times.entries()) {
    now.mockReturnValue(time);
    expect(nextEventBoundary(event, time)).toBe(times[index + 1]);
    const html = renderToStaticMarkup(createElement(Success, { event }));
    const value = buttons.mock.calls.at(-1)?.[0].value;
    expect(value).toContain(labels[index] + "：" + link);
    expect(html).toContain(value);
  }
});
