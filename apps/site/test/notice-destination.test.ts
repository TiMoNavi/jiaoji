import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, afterEach, expect, it, vi } from "vitest";
import type { ActivityView, NotificationTarget, TeamView } from "@jiaoji/schema";
import { ActivityPanel } from "@jiaoji/feature-activities/activity-panel";
import { panelPath } from "../../../packages/features/event/src/member/navigation";
import { actOnNotification } from "../../../packages/features/event/src/member/news/requests";

import { loadPages } from "../../../packages/features/activities/src/module-pages";

// 静态渲染没有挂载期。先载入被访问的真实页面，仍逐项检查标题、可见内容和操作。
beforeAll(async () => {
  await Promise.all([loadPages("schedule"), loadPages("team")]);
});

const boards = vi.hoisted(() => ({ items: [] as ActivityView[] }));
vi.mock("../../../packages/features/activities/src/activity-api", () => ({
  useActivities: () => ({ items: boards.items, role: "member", participant: true, onsite: false }),
}));

const eventId = randomUUID();
const first = randomUUID();
const second = randomUUID();
const original =
  "https://site.invalid/e/PAPER?from=event&activity=" + first + "&target=" + randomUUID() + "#news";
const application = randomUUID();
const day = "2032-08-28T00:00:00Z";
const base = { links: {}, open: true, version: 3 };
const card: TeamView = {
  id: randomUUID(),
  name: "小河队",
  leader_id: randomUUID(),
  remaining: 2,
  recruitment_open: true,
  members: [],
  gaps: [],
  recruiting: "",
};
const applicant = {
  user_id: randomUUID(),
  display_name: "申请者小文",
  note: "负责地图",
  application_id: application,
};

type Team = Extract<ActivityView, { kind: "team" }>;
type Schedule = Extract<ActivityView, { kind: "schedule" }>;

const teams = (id: string, team: TeamView, mine = true): Team => ({
  ...base,
  id,
  title: id === first ? "第一组队板" : "第二组队板",
  kind: "team",
  config: { max_size: 4, closes_at: null },
  data: { teams: [team], applied: [], my_team_id: mine ? team.id : null },
});
const earlier = teams(first, {
  ...card,
  applicants: [{ ...applicant, application_id: randomUUID() }],
});
const targetTeam = teams(second, {
  ...card,
  applicants: [
    {
      ...applicant,
      display_name: "申请者小乐",
      user_id: randomUUID(),
      application_id: randomUUID(),
    },
    applicant,
  ],
});
function schedule(id: string): Schedule {
  const item = {
    id: randomUUID(),
    title: id === first ? "纸桥" : "地图",
    starts_at: day,
    ends_at: null,
    track: "",
    location: "",
    speaker: "",
    description: "",
  };
  return {
    ...base,
    id,
    kind: "schedule",
    title: id === first ? "第一份日程" : "第二份日程",
    config: { items: [item] },
    data: { favorites: [item.id] },
  };
}

async function route(kind: "schedule" | "team_request" | "team_result") {
  const id = randomUUID();
  const target: NotificationTarget = {
    event_id: eventId,
    target_id: kind === "schedule" ? second : application,
    version: kind === "team_request" ? 1 : 2,
    kind,
  };
  const response = vi.fn(async () => Response.json({ status: "available", target }));
  vi.stubGlobal("fetch", response);
  const item = { id, kind, occurred_at: day, read_at: day, title: "变更提醒" };
  const result = await actOnNotification(
    eventId,
    { item, mode: "open" },
    new AbortController().signal,
  );
  expect(result.notice).toEqual(target);
  if (result.destination !== "schedule" && result.destination !== "team")
    throw new Error("没有对应板块");
  const url = new URL(panelPath(original, result.destination, result.notice), original);
  expect(url.searchParams.get("from")).toBe("event");
  expect(url.href).not.toContain(first);
  expect(panelPath(url.href, null)).toBe("/e/PAPER?from=event");
  expect(panelPath(url.href, result.destination)).toBe("/e/PAPER?from=event#" + result.destination);
  return url;
}

function render(url: URL, items: ActivityView[], event = eventId, ended = false) {
  boards.items = items;
  vi.stubGlobal("window", { location: url });
  vi.stubGlobal("location", url);
  return renderToStaticMarkup(
    createElement(ActivityPanel, {
      eventId: event,
      code: "PAPER",
      preferredId: first,
      kind: url.hash === "#team" ? "team" : "schedule",
      ended,
    }),
  );
}

afterEach(() => vi.unstubAllGlobals());

it("日程改期打开第二板块，不沿用第一板块与原条目；关闭、取消收藏和换场不回落", async () => {
  const url = await route("schedule");
  const a = schedule(first);
  const b = schedule(second);
  const html = render(url, [a, b]);
  expect(html).toContain("<h2>第二份日程</h2>");
  expect(html).toContain("地图");
  expect(html).not.toContain("纸桥");
  for (const changed of [
    render(url, [a]),
    render(url, [a, { ...b, open: false }]),
    render(url, [a, { ...b, version: 1 }]),
    render(url, [a, { ...b, data: { favorites: [] } }]),
    render(url, [a, b], randomUUID()),
  ]) {
    expect(changed).toContain("请返回活动主页");
    expect(changed).not.toContain("纸桥");
    expect(changed).not.toContain("地图");
  }
});

it("队长从第二组队板的通知定位到对应申请行，可以同意或拒绝", async () => {
  const url = await route("team_request");
  const html = render(url, [earlier, targetTeam]);
  expect(html).toContain("<h2>第二组队板</h2>");
  const row = html.slice(html.indexOf('data-ac-target="' + application + '"'));
  expect(row).toContain("申请者小文");
  expect(row).not.toContain("申请者小乐");
  expect(row).toContain("同意入队");
  expect(row).toContain("拒绝");
});

it("不把原申请替换为另一板块、撤下的队伍、仅管理员可见的名单或重提的申请", async () => {
  const url = await route("team_request");
  const next = { ...applicant, application_id: randomUUID() };
  for (const other of [
    { ...targetTeam, open: false },
    teams(second, { ...card, applicants: [applicant], hidden: true }),
    teams(second, { ...card, applicants: [applicant] }, false),
    teams(second, { ...card, applicants: [{ ...applicant, application_id: undefined }] }),
    teams(second, { ...card, applicants: [] }),
    teams(second, { ...card, applicants: [next] }),
    { ...targetTeam, config: { max_size: 5, closes_at: "2021-01-01T00:00:00Z" } },
  ]) {
    const html = render(url, [earlier, other]);
    expect(html).toContain("请返回活动主页");
    expect(html).not.toContain("同意入队");
    expect(html).not.toContain("申请者");
  }
  expect(render(url, [earlier, targetTeam], eventId, true)).not.toContain("同意入队");
  expect(render(url, [earlier, targetTeam], randomUUID())).not.toContain("申请者");
});

it.each(["accepted", "rejected"] as const)(
  "本人申请结果 %s 只定位匹配的当前结果",
  async (status) => {
    const url = await route("team_result");
    const result = teams(
      second,
      { ...card, my_application: { id: application, status } },
      status === "accepted",
    );
    const html = render(url, [earlier, result]);
    expect(html).toContain("<h2>第二组队板</h2>");
    expect(html).toContain('data-ac-target="' + application + '"');
    expect(html).toContain(status === "accepted" ? "入队申请已通过" : "本次入队申请未通过");
    expect(html).not.toContain("同意入队");
    const pending = teams(
      second,
      { ...card, my_application: { id: application, status: "pending" } },
      false,
    );
    expect(render(url, [earlier, pending])).toContain("请返回活动主页");
    expect(render(url, [earlier, targetTeam])).toContain("请返回活动主页");
  },
);

it("重复参数、丢失目标、板块类型变化都不会带到首个板块", async () => {
  const original = await route("team_request");
  for (const patch of [
    (url: URL) => url.searchParams.append("target", randomUUID()),
    (url: URL) => url.searchParams.delete("target"),
    (url: URL) => url.searchParams.set("activity", first),
    (url: URL) => url.searchParams.set("notice", "schedule"),
    (url: URL) => url.searchParams.set("notice_version", "2"),
  ]) {
    const url = new URL(original);
    patch(url);
    expect(render(url, [earlier, targetTeam])).toContain("请返回活动主页");
  }
});

it("已有队伍链接仍用明确的板块，主页普通入口保留默认板块", () => {
  const url = new URL(original);
  url.hash = "team";
  url.searchParams.set("activity", second);
  url.searchParams.set("target", card.id);
  expect(render(url, [earlier, targetTeam])).toContain("<h2>第二组队板</h2>");
  expect(render(new URL(panelPath(url.href, "team"), url), [earlier, targetTeam])).toContain(
    "<h2>第一组队板</h2>",
  );
});
