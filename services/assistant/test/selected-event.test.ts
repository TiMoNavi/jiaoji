import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { ASSISTANT_INTERNAL, toMcpToolName, type ResolvedAssistant } from "@jiaoji/schema";
import { paperWorkshop } from "./fixtures";

const closed = { enabled: false, reviewable: false, tools: [] };
const blocked = { denied: expect.any(String), output: null, directives: [] };

function secondWorkshop() {
  const fixture = paperWorkshop();
  const { state, service, signups } = fixture;
  state.matched = state.current = randomUUID();
  const current = vi.spyOn(signups, "currentEvent");
  const matched = vi.spyOn(signups, "matchEvent");
  const viewer = { user_id: state.owner.userId, event_id: state.eventId };
  const selected = async (
    purpose: "activity" | "people" = "people",
    event_id: string = state.eventId,
  ) => {
    const input = ASSISTANT_INTERNAL.resolve.input.parse({
      ...viewer,
      event_id,
      preset: "people",
      purpose,
    });
    const result = await service.api.resolve(input);
    return ASSISTANT_INTERNAL.resolve.output.parse(result).assistant;
  };
  const ask = (assistant: ResolvedAssistant, eventId: string = state.eventId) => {
    const input = ASSISTANT_INTERNAL.call.input.parse({
      ...assistant,
      owner: { ...state.owner, eventId },
      namespace: "match",
      name: toMcpToolName("match.event_info"),
      input: {},
    });
    return service.api.call(input);
  };
  const flags = () =>
    service.api.matchEnabled(
      ASSISTANT_INTERNAL.matchEnabled.input.parse({
        ...viewer,
        include_activity: true,
        selected_event: true,
      }),
    );
  return { ...fixture, selected, ask, flags, current, matched };
}

it("指定已入场第二场时，首页、对话和工具都只核准本人本场，不访问默认场", async () => {
  const { state, selected, ask, flags, current, matched, signups, run } = secondWorkshop();
  await expect(flags()).resolves.toEqual({ enabled: true, activity: true });
  for (const purpose of ["people", "activity"] as const) {
    const assistant = await selected(purpose);
    expect(assistant).toMatchObject({
      event_id: state.eventId,
      selected_event: true,
      enabled: true,
      purpose,
    });
    await expect(ask(assistant)).resolves.toMatchObject({ denied: null });
  }
  expect(current).not.toHaveBeenCalled();
  expect(matched).not.toHaveBeenCalled();
  expect(signups.standing).toHaveBeenCalledWith({
    event_id: state.eventId,
    user_id: state.owner.userId,
    verify_event: true,
  });
  expect(run).toHaveBeenCalledTimes(2);
});

it("无本场证明、选错场、被移出或关闭助手均不降级到默认活动", async () => {
  const { state, selected, flags, close, run, current, matched } = secondWorkshop();
  await expect(selected("people", randomUUID())).resolves.toMatchObject(closed);
  state.authorized = false;
  await expect(selected("activity")).resolves.toMatchObject(closed);
  await expect(flags()).resolves.toEqual({ enabled: false, activity: false });
  state.authorized = true;
  state.role = null;
  await expect(selected()).resolves.toMatchObject(closed);
  state.role = "member";
  close();
  await expect(selected("activity")).resolves.toMatchObject(closed);
  expect(run).not.toHaveBeenCalled();
  expect(current).not.toHaveBeenCalled();
  expect(matched).not.toHaveBeenCalled();
});

it("委派绑定当前入场，错误场、重入、撤稿和过期授权不能沿用", async () => {
  const { state, selected, ask, run } = secondWorkshop();
  const old = await selected();
  await expect(ask(old, randomUUID())).resolves.toMatchObject(blocked);
  await expect(ask({ ...old, revision: undefined })).resolves.toMatchObject(blocked);
  state.admission = randomUUID();
  await expect(ask(old)).resolves.toMatchObject(blocked);
  const fresh = await selected();
  expect(fresh.revision).not.toBe(old.revision);
  state.published = false;
  await expect(ask(fresh)).resolves.toMatchObject(blocked);
  await expect(selected()).resolves.toMatchObject(closed);
  const ordinary = await selected("activity");
  expect(ordinary.enabled).toBe(true);
  state.ended = true;
  await expect(ask(ordinary)).resolves.toMatchObject(blocked);
  await expect(selected("activity")).resolves.toMatchObject({
    enabled: false,
    reviewable: true,
    revision: ordinary.revision,
  });
  expect(run).not.toHaveBeenCalled();
});

it("工具返回前更换入场资格，已经查到的结果也要拦下", async () => {
  const { state, selected, ask, run } = secondWorkshop();
  const assistant = await selected("activity");
  run.mockImplementationOnce(async () => {
    state.admission = randomUUID();
    return { found: true };
  });
  await expect(ask(assistant)).resolves.toMatchObject(blocked);
  expect(run).toHaveBeenCalledTimes(1);
});

it("本场未发布只提示可完善画像，不给找人权限，开关和工具缺失单独处理", async () => {
  const { state, selected, flags, run, close, record } = secondWorkshop();
  state.published = false;
  const hint = async () => ASSISTANT_INTERNAL.matchEnabled.output.parse(await flags());
  const expected = { enabled: false, activity: true };
  await expect(hint()).resolves.toEqual({ ...expected, people_enabled: true });
  await expect(selected()).resolves.toMatchObject(closed);
  state.missing = ["match.feedback"];
  await expect(hint()).resolves.toEqual({ ...expected, people_enabled: false });
  state.missing = [];
  close();
  await expect(hint()).resolves.toEqual({ enabled: false, activity: false, people_enabled: false });
  Object.assign(state.settings[0]!, {
    enabled: true,
    capabilities: ["activity.schedule", "people.view"],
  });
  await expect(hint()).resolves.toEqual({ ...expected, people_enabled: false });
  state.ended = true;
  await expect(hint()).resolves.toEqual({ enabled: false, activity: false });
  state.ended = false;
  state.role = null;
  await expect(hint()).resolves.toEqual({ enabled: false, activity: false });
  expect(run).not.toHaveBeenCalled();
  expect(record).not.toHaveBeenCalled();
});

it("明确场次和默认场均按同场开关核对，关闭画像不影响已发布者，关闭找人不影响问活动", async () => {
  const { state, resolve, selected, flags, service, call, profiles, run } = secondWorkshop();
  state.current = state.matched = state.eventId;
  state.entrances = { profile: false };
  const old = await resolve();
  expect(old.enabled).toBe(true);
  expect((await resolve()).enabled).toBe(true);
  state.published = false;
  expect(await selected()).toMatchObject(closed);
  expect(await flags()).toMatchObject({ enabled: false, people_enabled: false, activity: true });
  state.entrances = { profile: false, people: false };
  state.published = true;
  profiles.publishedUserIds.mockClear();
  expect(await selected()).toMatchObject(closed);
  expect(await resolve()).toMatchObject(closed);
  expect((await selected("activity")).enabled).toBe(true);
  expect((await resolve("activity")).enabled).toBe(true);
  expect(await flags()).toMatchObject({ enabled: false, activity: true });
  expect(profiles.publishedUserIds).not.toHaveBeenCalled();
  const settings = await service.list(state.organizer, state.eventId);
  expect(
    settings.capabilities
      .filter((item) => item.name.startsWith("people."))
      .every((item) => !item.available),
  ).toBe(true);
  await expect(call("match.find", old)).resolves.toMatchObject(blocked);
  expect(run).not.toHaveBeenCalled();
});

it("工具等待期间关闭找人，不交付已取到的结果，活动用途仍能核准", async () => {
  const { state, selected, ask, run } = secondWorkshop();
  const people = await selected();
  run.mockImplementationOnce(async () => {
    state.entrances = { people: false };
    return { title: "不该交付的旧结果" };
  });
  const result = await ask(people);
  expect(result).toMatchObject(blocked);
  expect(JSON.stringify(result)).not.toContain("旧结果");
  expect((await selected("activity")).enabled).toBe(true);
});

it("默认活动也绑定本次入场，已派发和旧授权的工具都不能使用退场重进后的资格", async () => {
  const { state, resolve, call, run, signups } = paperWorkshop();
  const old = await resolve("activity");
  expect(signups.standing).toHaveBeenCalledWith({
    event_id: state.eventId,
    user_id: state.owner.userId,
    verify_event: true,
  });
  run.mockImplementationOnce(async () => {
    state.admission = randomUUID();
    return { title: "旧入场资格的结果" };
  });
  await expect(call("match.event_info", old)).resolves.toMatchObject(blocked);
  await expect(call("match.event_info", old)).resolves.toMatchObject(blocked);
  expect(run).toHaveBeenCalledTimes(1);
  const fresh = await resolve("activity");
  expect(fresh.revision).not.toBe(old.revision);
  await expect(call("match.event_info", fresh)).resolves.toMatchObject({ denied: null });
});
