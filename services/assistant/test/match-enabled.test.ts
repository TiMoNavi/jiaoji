import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { paperWorkshop } from "./fixtures";

function workshop() {
  const fixture = paperWorkshop();
  const { state, service } = fixture;
  const check = (event_id = state.eventId) =>
    service.api.matchEnabled({ user_id: state.owner.userId, event_id });
  return { ...fixture, check };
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
