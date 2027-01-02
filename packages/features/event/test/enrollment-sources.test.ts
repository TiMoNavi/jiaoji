import { afterEach, expect, it, vi } from "vitest";
import { registrationContext, verifyOwner } from "../src/enrollment/context";
import { needOffer, sendNeed } from "../src/enrollment/need";

const userId = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const eventId = "33333333-3333-4333-8333-333333333333";
const member = { eventId, userId };
const code = "MAP234";
const person = { id: userId, display_name: "小棠" };
const channel = {
  id: other,
  kind: "email",
  value: "fiction@example.invalid",
  audience: "connected",
};
const signup = "/api/events/" + eventId + "/roster/form/mine/reusable";
const needs = "/api/match/events/" + eventId + "/needs";
const previous = { role: "工程师", skills: ["结构设计"] };
const identity = "/api/account/me";
const contacts = "/api/me/contacts";
const repeat = { user_id: userId, previous, current: {} };
const mine = { default_visibility: "recommendation_only", writable: true, items: [] };
const input = {
  request_id: other,
  visibility: "recommendation_only" as const,
  text: "想交流纸桥承重测试",
};
const item = {
  id: other,
  version: 1,
  text: input.text,
  category: null,
  visibility: input.visibility,
  status: "active",
  expires_at: null,
};

function requests(responses: Record<string, unknown>) {
  const mock = vi.fn<typeof fetch>().mockImplementation(async (path, init) => {
    const key = String(path);
    if (key === needs && init?.method === "POST") return Response.json(item);
    if (!(key in responses)) throw new Error("多余的调用");
    return Response.json(responses[key]);
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}
afterEach(() => vi.unstubAllGlobals());

it("只有本场的本人资料读取携带邀请，联系方式不在带入内容里", async () => {
  const mock = requests({ [identity]: person, [contacts]: { items: [channel] }, [signup]: repeat });
  const data = await registrationContext({ eventId, code });
  expect(data.account).toEqual(person);
  expect(data.contacts).toHaveLength(1);
  expect(data.previous).toEqual(previous);
  expect(data.current).toEqual({});
  for (const [path, init] of mock.mock.calls) {
    expect(init?.method).toBe("GET");
    expect(init?.body).toBeUndefined();
    expect(new Headers(init?.headers).get("X-Invite-Code")).toBe(path === signup ? code : null);
  }
});

it("切换账号时不得带入另一个人的答案，提交前也要重新核对身份", async () => {
  requests({
    [identity]: person,
    [contacts]: { items: [] },
    [signup]: { ...repeat, user_id: other },
  });
  await expect(registrationContext({ eventId, code })).rejects.toMatchObject({ code: "forbidden" });
  await expect(verifyOwner(other)).rejects.toMatchObject({ code: "forbidden" });
});

it("服务误把其他资料放进可复用数据时阻止渲染和提交", async () => {
  requests({
    [identity]: person,
    [contacts]: { items: [] },
    [signup]: { ...repeat, previous: { ...previous, size: "S" } },
  });
  await expect(registrationContext({ eventId, code })).rejects.toThrow("未能核对");
});

it("第二场只写本场需要，尊重论坛默认可见范围，不携带邀请码或报名信息", async () => {
  const mock = requests({ [identity]: person, [needs]: mine });
  expect(await needOffer(member)).toBe("recommendation_only");
  await sendNeed(member, input);
  const writes = mock.mock.calls.filter(([, init]) => init?.method !== "GET");
  expect(writes).toHaveLength(1);
  const [[url, init]] = writes;
  expect(url).toBe(needs);
  expect(new Headers(init?.headers).has("X-Invite-Code")).toBe(false);
  expect(JSON.parse(String(init?.body))).toEqual({ ...input, category: null, expires_at: null });
});

it("已有需要、已结束或换号都不能覆盖以前内容", async () => {
  for (const row of [
    { ...mine, items: [item] },
    { ...mine, writable: false },
  ]) {
    const mock = requests({ [identity]: person, [needs]: row });
    expect(await needOffer(member)).toBeNull();
    await expect(sendNeed(member, input)).rejects.toThrow("保留原内容");
    await expect(sendNeed({ eventId, userId: other }, input)).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(mock.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
  }
});
