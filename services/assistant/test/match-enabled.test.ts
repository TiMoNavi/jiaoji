import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { paperWorkshop } from "./fixtures";

function workshop() {
  const fixture = paperWorkshop();
  const { state, service } = fixture;
  const check = (event_id = state.eventId) =>
    service.api.matchEnabled({ user_id: state.owner.userId, event_id });
  const both = (event_id = state.eventId) =>
    service.api.matchEnabled({ user_id: state.owner.userId, event_id, include_activity: true });
  return { ...fixture, check, both };
}

it("首页只核对本场的找人资格和开关，不执行工具或生成消息", async () => {
  const { check, run, record, state } = workshop();
  await expect(check()).resolves.toEqual({ enabled: true });
  await expect(check(randomUUID())).resolves.toEqual({ enabled: false });
  state.current = randomUUID();
  await expect(check()).resolves.toEqual({ enabled: false });
  state.current = null;
  await expect(check()).resolves.toEqual({ enabled: false });
  state.current = state.eventId;
  state.matched = null;
  await expect(check()).resolves.toEqual({ enabled: false });
  expect(run).not.toHaveBeenCalled();
  expect(record).not.toHaveBeenCalled();
});

it("本人未发布、撤回或被移出后，首页的对话找人关闭", async () => {
  const { state, check, run } = workshop();
  state.published = false;
  await expect(check()).resolves.toEqual({ enabled: false });
  state.published = true;
  await expect(check()).resolves.toEqual({ enabled: true });
  state.role = null;
  await expect(check()).resolves.toEqual({ enabled: false });
  expect(run).not.toHaveBeenCalled();
});

it("保留日程但关闭找人时，首页、旧找人委派和新对话都不放行，普通问答照常", async () => {
  const { state, check, resolve, close, call, run } = workshop();
  const old = await resolve("people");
  close();
  await expect(check()).resolves.toEqual({ enabled: false });
  Object.assign(state.settings[0]!, {
    enabled: true,
    capabilities: ["activity.schedule", "people.view"],
  });
  await expect(check()).resolves.toEqual({ enabled: false });
  await expect(resolve()).resolves.toMatchObject({ enabled: false, reviewable: false, tools: [] });
  await expect(call("match.get_person", old)).resolves.toMatchObject({
    denied: expect.any(String),
  });
  await expect(resolve("activity")).resolves.toMatchObject({
    enabled: true,
    tools: ["activity.schedule", "ui.ask_choice"],
  });
  expect(run).not.toHaveBeenCalled();
});

it("缺工具或读取开关期间关闭找人，不能以活动信息权限代替", async () => {
  const { state, check, tools, close, resolve } = workshop();
  state.missing = ["match.feedback"];
  await expect(check()).resolves.toEqual({ enabled: false });
  await expect(resolve()).resolves.toMatchObject({ enabled: false, reviewable: false });
  state.missing = [];
  const original = await tools();
  tools.mockImplementationOnce(async () => {
    close();
    return original;
  });
  await expect(check()).resolves.toEqual({ enabled: false });
});

const closed = { enabled: false, activity: false };

it("一次取齐两个新提问入口，读一次资格和配置，不执行工具，旧请求只返回原字段", async () => {
  const { both, check, signups, profiles, activities, tools, run, record } = workshop();
  const current = vi.spyOn(signups, "currentEvent");
  const matched = vi.spyOn(signups, "matchEvent");
  await expect(both()).resolves.toEqual({ enabled: true, activity: true });
  for (const read of [
    current,
    matched,
    signups.standing,
    profiles.publishedUserIds,
    activities.enabledKinds,
    tools,
  ])
    expect(read).toHaveBeenCalledTimes(1);
  expect(run).not.toHaveBeenCalled();
  expect(record).not.toHaveBeenCalled();
  await expect(check()).resolves.toEqual({ enabled: true });
});

it("未发布只能问活动，发布后两种都可用，能力关闭后立即分别收回", async () => {
  const { state, both, close, resolve } = workshop();
  state.published = false;
  await expect(both()).resolves.toEqual({ enabled: false, activity: true });
  state.published = true;
  await expect(both()).resolves.toEqual({ enabled: true, activity: true });
  close();
  await expect(both()).resolves.toEqual(closed);
  Object.assign(state.settings[0]!, {
    enabled: true,
    capabilities: ["activity.schedule", "people.view"],
  });
  await expect(both()).resolves.toEqual({ enabled: false, activity: true });
  state.kinds = [];
  await expect(both()).resolves.toEqual(closed);
  state.settings[0]!.capabilities = ["people.find"];
  await expect(both()).resolves.toEqual({ enabled: true, activity: false });
  expect((await resolve("activity")).enabled).toBe(false);
});

it("场次不符、入场失效、活动已结束均不能新问；结束后仍按权限回看", async () => {
  const { state, both, resolve, tools } = workshop();
  await expect(both(randomUUID())).resolves.toEqual(closed);
  expect(tools).not.toHaveBeenCalled();
  state.matched = null;
  await expect(both()).resolves.toEqual(closed);
  state.matched = state.eventId;
  state.current = randomUUID();
  await expect(both()).resolves.toEqual(closed);
  state.current = null;
  await expect(both()).resolves.toEqual(closed);
  for (const purpose of ["people", "activity"] as const)
    await expect(resolve(purpose)).resolves.toMatchObject({ enabled: false, reviewable: true });
  state.current = state.eventId;
  state.role = null;
  await expect(both()).resolves.toEqual(closed);
});

it("工具清单返回时重新读取已被关闭的配置，不能短暂展示两个入口", async () => {
  const { both, tools, close } = workshop();
  const providers = await tools();
  tools.mockImplementationOnce(async () => {
    close();
    return providers;
  });
  await expect(both()).resolves.toEqual(closed);
});
