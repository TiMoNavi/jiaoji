import type { EventSummary } from "@jiaoji/schema";
import { newRequestId } from "../src/lib/utils";
import { expect, it } from "vitest";
import { activeEvents, currentEvent, eventPhase, landingFor } from "../src/lib/session";

it.each([
  ["/start?code=map234", "/e/MAP234?join=1"],
  ["/go?code=BRD567", "/e/BRD567?join=1"],
  ["/e/MAP234", "/e/MAP234"],
  ["/e/map234?join=1&src=qr#join", "/e/MAP234?join=1"],
  ["/e/BRD567?code=MAP234&unrelated=xyz", "/e/BRD567"],
  ["/e/BRD567?join=1&roster=sample_1-Z", "/e/BRD567?roster=sample_1-Z"],
  ["/start?code=MAP234&roster=sample_1-Z&source=x", "/e/MAP234?roster=sample_1-Z"],
  ["/start?code=MAP234&roster=%2F", "/e/MAP234"],
  ["/start?code=MAP234&roster=a&roster=b", "/e/MAP234"],
  ["/e/MAP234?roster=" + "x".repeat(81), "/e/MAP234"],
])("只保留原邀请的活动与允许参数 %s", (request, expected) => {
  expect(landingFor(request)).toBe(expected);
});

it.each([
  undefined,
  null,
  "",
  "/",
  "/go",
  "/events",
  "/go?code=BAD",
  "/start?code=MAP234&code=BRD567",
  "/e/MAP234/more",
  "/e/0OIL12",
  "/register",
  "/login?return_to=/go",
  "https://example.invalid/e/MAP234",
  "//example.invalid/e/MAP234",
  "/\\example.invalid",
])("没有明确且有效的目标时回我的活动 %s", (request) => {
  expect(landingFor(request)).toBe("/events");
});

it.each([
  "/organizer/new",
  "/organizer/new/form",
  "/organizer/new/chat",
  "/organizer/host-1#event-registration",
  "/organizer/host-1#event-change-join_policy",
  "/organizer/host-1#event-activity-a1",
  "/organizer/host-1/checkin/b?code=MAP234#desk",
  "/organizer/host-1/checkin/b#desk",
  "/events#event-host-1",
  "/organizer/host-1",
  "/organizer/a/checkin/b?code=MAP234",
  "/checkin?event=e&activity=a&t=scan&code=MAP234",
  "/find",
  "/find?mode=activity",
  "/chat?from=find",
  "/chat",
  "/me",
  "/inbox",
  "/start?edit=1",
])("保留主动访问的入口，签到码不当作报名邀请码 %s", (request) => {
  expect(landingFor(request)).toBe(request);
});

it.each([
  ["/organizer/new?chat=1", "/organizer/new/chat"],
  ["/organizer/new?mode=chat", "/organizer/new/chat"],
  ["/organizer/new/chat?text=原话#event-edit", "/organizer/new/chat"],
  ["/organizer/new#event-edit", "/organizer/new"],
  ["/organizer/a?ignore=yes#event-report", "/organizer/a#event-report"],
  ["/organizer/a/checkin/b?code=MAP234&next=other#desk", "/organizer/a/checkin/b?code=MAP234#desk"],
  ["/organizer/a/checkin/b#event-report", "/organizer/a/checkin/b"],
  ["/organizer/a#desk", "/organizer/a"],
  ["/organizer/a#event-activity-x?text=private", "/organizer/a"],
  ["/organizer/a#event-edit%2Fabc", "/organizer/a"],
  ["/events#event-姓名", "/events"],
])("登录后回到指定页，仅保留符合用途的锚点和参数 %s", (request, target) => {
  expect(landingFor(request)).toBe(target);
  expect(landingFor(target)).toBe(target);
});

it("普通问答和发布回跳只认指定入口与活动编号", () => {
  const event = "234a7cc0-9c7f-4692-b6e0-5e6f89e75a8e";
  expect(landingFor("/find?mode=activity&code=BAD")).toBe("/find?mode=activity");
  expect(landingFor("/find?event=" + event + "&name=demo")).toBe("/find?event=" + event);
  expect(landingFor("/find?event=BAD")).toBe("/events");
  expect(landingFor("/find?event=" + event + "&event=" + event)).toBe("/events");
  expect(landingFor("/find?mode=activity&mode=people")).toBe("/find");
  expect(landingFor("/chat?from=find&return_to=elsewhere")).toBe("/chat?from=find");
  expect(landingFor("/chat?from=find&from=other")).toBe("/chat");
});

it("手填邀请码只决定回跳，不能换掉原邀请", () => {
  expect(landingFor("/events", "map234")).toBe("/e/MAP234?join=1");
  expect(landingFor("/e/BRD567", "MAP234")).toBe("/e/BRD567");
});

const event: EventSummary = {
  id: "234a7cc0-9c7f-4692-b6e0-5e6f89e75a8e",
  status: "published",
  code: "MAP234",
  title: "河岸创作夜",
  starts_at: null,
  ends_at: null,
  location: "创作工坊",
  role: "member",
  state: "active",
  member_count: 1,
};

it("手动推进从发布开始计算，优先于定时和时间待定的场次，结束后不再入选", () => {
  const pending = { ...event, time_pending: true };
  const later = {
    ...event,
    id: "future",
    starts_at: new Date(Date.now() + 86_400_000).toISOString(),
  };
  const manual = { ...event, id: "live", role: "organizer" as const, untimed: true };
  const ended = { ...manual, ends_at: new Date(Date.now() - 1).toISOString() };
  expect(eventPhase(pending)).toBe("upcoming");
  expect(eventPhase(manual)).toBe("live");
  expect(eventPhase({ ...manual, status: "draft" })).toBe("upcoming");
  expect(eventPhase({ ...manual, status: "cancelled" })).toBe("ended");
  expect(eventPhase(ended)).toBe("ended");
  expect(currentEvent({ joined: [pending, later], organized: [manual] })).toBe(manual);
  expect(currentEvent({ joined: [pending, later], organized: [ended] })).toBe(later);
  expect(currentEvent({ joined: [pending], organized: [ended] })).toBe(pending);
  expect(currentEvent({ joined: [], organized: [ended] })).toBeNull();
});

it("名单只认有效成员，老场可回顾，待审、被拒和移出不能拿到入场入口", () => {
  const past = { ...event, ends_at: "2024-01-01T00:00:00.000Z" };
  const joined: EventSummary[] = [
    past,
    { ...event, state: "pending" },
    { ...event, state: "left" },
    { ...event, state: "removed" },
  ];
  expect(activeEvents({ joined, organized: [] })).toEqual([past]);
});

const routeEvent = "d9dc90d5-cc30-4426-b1b2-1d8606079734";
const routeActivity = "fb3f5979-bb6b-4207-a3b6-b15e8a62bef7";
const routeTeam = "f0d77096-4141-4f86-8071-4cb4f4358df7";

it.each([
  `/chat?event=${routeEvent}`,
  `/chat?event=${routeEvent}&step=review`,
  `/me?event=${routeEvent}`,
  `/find?event=${routeEvent}&mode=activity`,
  `/chat?from=find&event=${routeEvent}&via=talk`,
  `/chat?from=find&event=${routeEvent}&via=discover&direction=interest&kind=person`,
  `/discover?event=${routeEvent}&via=team&activity=${routeActivity}&team=${routeTeam}&gap=0`,
  `/inbox?event_id=${routeEvent}&grant_id=${routeActivity}&tab=contacts`,
  `/inbox?event_id=${routeEvent}&target_id=${routeActivity}&recommendation_id=${routeTeam}`,
])("登录后只恢复已校验的目标，丢弃自由文本和外部网址 %s", (path) => {
  expect(landingFor(path + "&need=私人需要&return_to=elsewhere#jump")).toBe(path);
});

it.each([
  "/discover",
  "/discover?event=BAD",
  `/chat?from=find&event=${routeEvent}&via=team&team=${routeTeam}`,
  `/chat?from=find&event=${routeEvent}&via=team&via=talk`,
  `/chat?from=find&event=${routeEvent}&event=${routeEvent}`,
])("残缺或重复的活动标识不能误选另一个入口 %s", (path) => {
  expect(landingFor(path)).toBe("/events");
});

it("返回本场的联系方式设置和发布核对页，忽略其他锚点、非法步骤和重复场次", () => {
  expect(landingFor("/me#contacts")).toBe("/me#contacts");
  expect(landingFor(`/me?event=${routeEvent}&otherabc=x#contacts`)).toBe(
    `/me?event=${routeEvent}#contacts`,
  );
  expect(landingFor(`/me?event=${routeEvent}&event=${routeActivity}`)).toBe("/events");
  expect(landingFor("/me#hidden")).toBe("/me");
  expect(landingFor("/chat?step=review")).toBe("/chat?step=review");
  expect(landingFor("/chat?step=publish")).toBe("/chat");
  expect(landingFor("/chat?from=find&step=review")).toBe("/chat?from=find");
});

it("不能用字段名夹带缺口和需要原文", () => {
  const base = `/discover?event=${routeEvent}`;
  expect(landingFor(base + "&via=discover&kind=未授权信息&direction=私密内容")).toBe(
    base + "&via=discover",
  );
  expect(landingFor(base + "&via=team&gap=原文")).toBe(base + "&via=team");
});

it("从开始的第一毫秒到结束前可参加，截止时刻可回顾", () => {
  const starts_at = "2026-12-27T00:00:00Z";
  const ends_at = "2026-12-27T09:00:00Z";
  const scheduled = { ...event, starts_at, ends_at };
  expect(eventPhase(scheduled, Date.parse(starts_at) - 1)).toBe("upcoming");
  expect(eventPhase(scheduled, Date.parse(starts_at))).toBe("live");
  expect(eventPhase(scheduled, Date.parse(ends_at) - 1)).toBe("live");
  expect(eventPhase(scheduled, Date.parse(ends_at))).toBe("ended");
});

it("局域网页面发出的请求号符合 UUID v4 格式", () => {
  const ids = Array.from({ length: 50 }, () => newRequestId());
  expect(new Set(ids).size).toBe(ids.length);
  for (const id of ids) {
    expect(id).toMatch(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-)4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  }
});
