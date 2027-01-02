import { randomUUID } from "node:crypto";
import { AppError } from "@jiaoji/server";
import { expect, test, vi } from "vitest";
import { eventId, field, memberRequest, read, scene, visit } from "./member-home-samples";

const temporary = async (): Promise<never> => {
  throw new Error("内部原因，不对外返回");
};

test("请先登录，不能借查询参数替换本人或本场", async () => {
  const { sources } = scene();
  const member = vi.spyOn(sources.signups, "membership");
  expect((await visit(sources, "", null)).status).toBe(401);
  expect((await visit(sources, "?track=" + "甲".repeat(31))).status).toBe(422);
  expect((await visit(sources, "?track=甲&track=乙")).status).toBe(422);
  expect(member).not.toHaveBeenCalled();
  const response = await visit(sources, "?user_id=" + randomUUID() + "&event_id=" + randomUUID());
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  expect(member).toHaveBeenCalledWith(memberRequest);
  const body = await response.text();
  expect(body).not.toContain("不应出现在首页");
  expect(body).not.toContain(memberRequest.user_id);
});

test.each(["pending", "removed", "left", null])("身份 %s 时不读取场内信息", async (state) => {
  const { member, sources } = scene();
  sources.signups.membership = async () => ({ member: state ? { ...member, state } : null });
  const event = vi.spyOn(sources.events, "memberHome");
  const notifications = vi.spyOn(sources.notifications, "summary");
  expect((await visit(sources)).status).toBe(404);
  expect(event).not.toHaveBeenCalled();
  expect(notifications).not.toHaveBeenCalled();
});

test("不可见的活动和其他场的响应都不拼进本场", async () => {
  const { sources, event } = scene();
  const notices = vi.spyOn(sources.notifications, "summary");
  sources.events.memberHome = async () => ({ event: null });
  expect((await visit(sources)).status).toBe(404);
  sources.events.memberHome = async () => ({ event: { ...event, id: randomUUID() } });
  expect((await visit(sources)).status).toBe(404);
  expect(notices).not.toHaveBeenCalled();
});

test("加载期间退出、移出再入场或其他来源明确拒绝时不返回旧记录", async () => {
  const { sources, member } = scene();
  vi.spyOn(sources.signups, "membership")
    .mockResolvedValueOnce({ member })
    .mockResolvedValueOnce({ member: null });
  const lost = await visit(sources);
  expect(lost.status).toBe(404);
  expect(await lost.text()).not.toContain("集合点");
  vi.spyOn(sources.signups, "membership")
    .mockResolvedValueOnce({ member })
    .mockResolvedValueOnce({ member: { ...member, joined_at: "2031-09-17T01:00:00.000Z" } });
  expect((await visit(sources)).status).toBe(404);
  sources.activities.home = async () => {
    throw new AppError("forbidden", "不应带出的活动名称");
  };
  const denied = await visit(sources);
  expect(denied.status).toBe(404);
  expect(await denied.text()).not.toContain("不应带出");
});

test("入场核验或本场信息不可用，不沿用历史授权", async () => {
  for (const source of ["signups", "events"]) {
    const { sources } = scene();
    if (source === "signups") sources.signups.membership = temporary;
    else sources.events.memberHome = temporary;
    const response = await visit(sources);
    expect(response.status).toBe(503);
    expect(await response.text()).not.toMatch(/内部原因|集合点/);
  }
});

test("同一场切段时重读整页，海报和通知只返回新版本", async () => {
  const { sources, event, notification, activity } = scene();
  const updated = {
    ...event,
    phase_version: 6,
    current_phase: "team",
    settings: { ...event.settings, poster_id: randomUUID() },
  };
  vi.spyOn(sources.events, "memberHome")
    .mockResolvedValueOnce({ event })
    .mockResolvedValue({ event: updated });
  vi.spyOn(sources.notifications, "summary")
    .mockResolvedValueOnce(notification)
    .mockResolvedValue({ items: [], unread_count: 0 });
  vi.spyOn(sources.activities, "home")
    .mockResolvedValueOnce(activity)
    .mockResolvedValue({ ...activity, modules: [field("team")] });
  const home = await read(sources);
  expect(home).toMatchObject({
    event_id: eventId,
    current_phase: "team",
    phase_version: 6,
    poster: { poster_id: updated.settings.poster_id, title: "河岸创作夜", location: "纸桥馆" },
    main: { button: { target: "team" } },
    notifications: { items: [], unread_count: 0 },
  });
});

test("持续切段时停止重读并提示刷新，旧段通知不得带出", async () => {
  const { sources, event } = scene();
  let revision = 1;
  sources.events.memberHome = async () => ({ event: { ...event, phase_version: revision++ } });
  const response = await visit(sources);
  expect(response.status).toBe(409);
  expect(await response.text()).not.toContain("集合点");
  expect(revision).toBeLessThanOrEqual(5);
});

test("通知、画像和现场服务短暂不可用时不伪造空通知、未开始或本人未完成", async () => {
  const { sources, event } = scene();
  event.current_phase = "team";
  sources.notifications.summary = sources.activities.home = sources.profiles.home = temporary;
  const home = await read(sources);
  expect(home.notifications).toBeNull();
  expect(home.profile.state).toBe("unavailable");
  expect(home.recommend).toMatchObject({ state: "unavailable", action: "retry", return_to: null });
  expect(
    home.slots.slice(0, 7).every((slot) => slot.status === "unavailable" && !slot.activity),
  ).toBe(true);
  expect(home.slots[7]).toMatchObject({ status: "available", kind: "plaza" });
  expect(home.schedule.mode).toBe("unavailable");
  expect(home.main.button.target).toBe("retry");
  expect(home.issues).toEqual(expect.arrayContaining(["activities", "profiles", "notifications"]));
  event.current_phase = "signup";
  const signup = await read(sources);
  expect(signup.main.steps[1]).toMatchObject({ target: "profile", progress: "unavailable" });
});

test("不能用其他活动或已经结束的资料填充本场进度", async () => {
  const { sources, activity } = scene();
  activity.modules = [field("team", "completed")];
  activity.event_id = randomUUID();
  expect((await read(sources)).slots[2]?.status).toBe("unavailable");
  activity.event_id = eventId;
  activity.ended = true;
  expect((await read(sources)).slots[2]?.status).toBe("unavailable");
});
