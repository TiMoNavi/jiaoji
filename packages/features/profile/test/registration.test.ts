import { afterEach, expect, it, vi } from "vitest";
import type { DraftView } from "../src/use-draft";
import { carryRegistration, registrationSections } from "../src/registration";
import { originLabel } from "../src/cards/evidence";

const event = "42c1cf43-30bc-4850-a5c8-3d7c4905a8ae";
const user = "795188ca-c0b2-488e-877b-2405cb6d0324";
const owner = { owner_id: user, draft_version: 7, event: { id: event, title: "纸桥散步日" } };
const current = { role: "地图编辑", skills: ["制版", "调色"] };
const previous = { role: "过往的身份", skills: ["过往的技能"] };
const updated = { ...owner, draft_version: 8, profile: { facts: [] } };
const signal = () => new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());

function responses(body: unknown, next: unknown = updated) {
  const request = vi.fn(async (_url: string, options: RequestInit) =>
    Response.json(options.method === "PUT" ? next : body),
  );
  vi.stubGlobal("fetch", request);
  return request;
}

it("只在本人本场写入明确映射的当前答案，原报名表和上一场答案都不回传", async () => {
  const request = responses({ user_id: user, current, previous });
  expect(await carryRegistration(owner, event, signal())).toEqual(updated);
  const [read, write] = request.mock.calls;
  expect(request).toHaveBeenCalledTimes(2);
  expect(read![0]).toBe("/api/events/" + event + "/roster/form/mine/reusable");
  expect(read![1].method).toBe("GET");
  expect(write![0]).toBe("/api/me/profile/registration?event_id=" + event);
  expect(write![1].method).toBe("PUT");
  expect(JSON.parse(String(write![1].body))).toEqual({
    user_id: user,
    draft_version: 7,
    answers: current,
  });
});

it("未选本场、旧版草稿、没有映射答案时不写入也不沿用上一场", async () => {
  const request = responses({ user_id: user, current: {}, previous });
  expect(await carryRegistration(owner, user, signal())).toBeUndefined();
  expect(
    await carryRegistration({ ...owner, owner_id: undefined }, event, signal()),
  ).toBeUndefined();
  expect(request).not.toHaveBeenCalled();
  expect(await carryRegistration(owner, event, signal())).toBeUndefined();
  expect(request).toHaveBeenCalledTimes(1);
});

it("意外带出的主办方专用项、联系方式、换账号均不能写入画像", async () => {
  for (const wrong of [
    { user_id: event, current, previous },
    { user_id: user, current: { role: "map@example.test" }, previous },
    { user_id: user, current: { ...current, size: "XXL" }, previous },
  ]) {
    const request = responses(wrong);
    await expect(carryRegistration(owner, event, signal())).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  }
});

it("迟到结果如跨场、换人或倒退版本均不能用于更新草稿", async () => {
  for (const next of [
    { ...updated, event: { id: user, title: "另一场" } },
    { ...updated, owner_id: event },
    { ...updated, draft_version: 6 },
  ]) {
    responses({ user_id: user, current, previous }, next);
    await expect(carryRegistration(owner, event, signal())).rejects.toThrow();
  }
});

it("首屏按身份、会什么各算一项，分开核对，已移除的不再出现", () => {
  const view = {
    registration: { a: "role", b: "skills", c: "skills", d: "skills" },
    profile: { facts: [{ id: "b" }, { id: "a" }, { id: "c" }, { id: "manual" }] },
  } as DraftView;
  const sections = registrationSections(view);
  expect(sections.map(({ label, facts }) => [label, facts.map((fact) => fact.id)])).toEqual([
    ["身份", ["a"]],
    ["会什么", ["b", "c"]],
  ]);
  expect(
    originLabel({
      id: "f_7Kx2mP9q",
      registration: "skills",
      origin: "user",
      source: { kind: "user_edit" },
      edited: false,
      confirmed: false,
    }),
  ).toContain("报名");
});
it("两个页面同时带入，后来的页面只用本人最新草稿号重试一次", async () => {
  const conflict = Response.json({ error: { code: "version_conflict" } }, { status: 409 });
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ user_id: user, current, previous }))
    .mockResolvedValueOnce(conflict)
    .mockResolvedValueOnce(Response.json(updated))
    .mockResolvedValueOnce(Response.json(updated));
  vi.stubGlobal("fetch", request);
  expect(await carryRegistration(owner, event, signal())).toEqual(updated);
  expect(request).toHaveBeenCalledTimes(4);
  expect(request.mock.calls[2]?.[0]).toEqual("/api/me/profile/draft?event_id=" + event);
  const repeat = JSON.parse(request.mock.calls[3]?.[1].body);
  expect(repeat).toEqual({ user_id: user, draft_version: 8, answers: current });
});
