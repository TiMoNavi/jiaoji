import type { EventSummary } from "@jiaoji/schema";
import { expect, it } from "vitest";
import { activeEvents, landingFor } from "../src/lib/session";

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
  "/organizer/host-1",
  "/organizer/a/checkin/b?code=MAP234",
  "/checkin?event=e&activity=a&t=scan&code=MAP234",
  "/find",
  "/chat",
  "/me",
  "/inbox",
  "/start?edit=1",
])("保留主动访问的入口，签到码不当作报名邀请码 %s", (request) => {
  expect(landingFor(request)).toBe(request);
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
