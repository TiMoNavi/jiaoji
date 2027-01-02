import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { checkedRoster, planetDetail } from "../components/flow/find-roster";

const reader = { eventId: randomUUID(), userId: randomUUID() };
const id = randomUUID();
const key = randomUUID();
const person = { id, recommendation_id: key, display_name: "青桥" };
const roster = { event_id: reader.eventId, visible: true, paused: false, items: [person] };
const thread = randomUUID();

afterEach(() => vi.unstubAllGlobals());

it("跨场、超限、重号、混入本人、未授权或可能包含联系方式的成员均不显示", () => {
  const checked = checkedRoster(roster, reader);
  expect(checked.data).toEqual(roster);
  expect(() => checkedRoster(roster, reader, new Map())).toThrow();
  expect(() => checkedRoster(roster, reader, new Map([[key, thread]]))).toThrow();
  for (const invalid of [
    { event_id: randomUUID() },
    { items: [{ ...person, id: reader.userId }] },
    { items: [{ ...person, recommendation_id: undefined }] },
    { items: [{ ...person, display_name: "微博:bridge" }] },
    { items: [{ ...person, display_name: "me@example.invalid" }] },
    { items: [person, { ...person, recommendation_id: randomUUID() }] },
    { items: [person, { ...person, id: randomUUID() }] },
    {
      items: Array.from({ length: 25 }, () => ({
        ...person,
        id: randomUUID(),
        recommendation_id: randomUUID(),
      })),
    },
    { visible: false },
    { paused: true },
  ])
    expect(() => checkedRoster({ ...roster, ...invalid }, reader)).toThrow();
});

it("未建立对话也可按原推荐号查看详情，不读取原对话和活动报名名单", async () => {
  const detail = { brief: { id, recommendation_id: key } };
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json(roster))
    .mockResolvedValueOnce(Response.json({ id: reader.userId }))
    .mockResolvedValueOnce(Response.json(detail));
  vi.stubGlobal("fetch", request);
  expect(await planetDetail(reader, thread, id, key)).toEqual(detail);
  expect(request.mock.calls.map(([path]) => path)).toEqual([
    "/api/match/events/" + reader.eventId + "/planet?review=" + key,
    "/api/account/me",
    "/api/match/people/" + id + "?event_id=" + reader.eventId + "&recommendation_id=" + key,
  ]);
  for (const [, init] of request.mock.calls) expect(init.cache).toBe("no-store");
});

it("换号、旧号失效或名单临时关闭时，点头像不再发出详情请求", async () => {
  for (const invalid of [
    { data: roster, user: randomUUID() },
    { data: { ...roster, items: [] }, user: reader.userId },
    { data: { ...roster, visible: false, items: [] }, user: reader.userId },
  ]) {
    const request = vi
      .fn()
      .mockResolvedValueOnce(Response.json(invalid.data))
      .mockResolvedValueOnce(Response.json({ id: invalid.user }));
    vi.stubGlobal("fetch", request);
    await expect(planetDetail(reader, thread, id, key)).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(request).toHaveBeenCalledTimes(2);
  }
});

it("没有推荐号不回退到历史对话或新的一批推荐", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  await expect(planetDetail(reader, thread, id, undefined)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});
