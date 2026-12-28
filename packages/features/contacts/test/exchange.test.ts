import { expect, test, afterEach, vi } from "vitest";
import { loadTarget, deliver, list, decide, meeting } from "../src/service";
const eventId = "b71927a3-5060-4c74-aba0-a53fe14a3444";
const grantId = "e26371e9-56b7-453d-b232-7164f923e657";
const targetId = "1e57baeb-ff74-405e-a750-35545cbc1ea9";
const recommendationId = "9eafaa91-f22c-49f1-9a90-b16095c442d7";
const source = { eventId, targetId, recommendationId };
const peer = {
  id: targetId,
  recommendation_id: recommendationId,
  name: "虚构成员",
  handle: "demo",
};
const signal = new AbortController().signal;
const inbox = { incoming: [], outgoing: [], contacts: [] };
afterEach(() => vi.unstubAllGlobals());
function respond(...data: unknown[]) {
  const fetcher = vi.fn(async (_path: string, _options: RequestInit) => {
    const item = data.shift();
    if (item instanceof Error) throw item;
    return item instanceof Response ? item : Response.json(item);
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher.mock.calls;
}

test("确认对象只读原场原卡，不携带对方需要或联系方式", async () => {
  const calls = respond({ brief: { ...peer, secret: "私密" } });
  expect(await loadTarget(source, signal)).toEqual({ name: peer.name, handle: peer.handle });
  expect(calls[0][0]).toBe(
    `/api/match/people/${targetId}?event_id=${eventId}&recommendation_id=${recommendationId}`,
  );
  expect(calls[0][1].method).toBe("GET");
});
test("目标、推荐或权限变更一律不另找来源", async () => {
  const calls = respond(
    { brief: { ...peer, id: grantId } },
    { brief: { ...peer, recommendation_id: grantId } },
    { brief: { ...peer, recommendation_id: undefined } },
  );
  for (let i = 0; i < 3; i++) await expect(loadTarget(source, signal)).rejects.toThrow();
  expect(calls).toHaveLength(3);
});
test("确认发送时带上原始来源和同一次操作编号，已有同向申请可以定位原请求", async () => {
  const calls = respond({ id: grantId, status: "pending", already_sent: true });
  const receipt = await deliver(source, "  想聊插画  ", grantId, signal);
  expect(JSON.parse(String(calls[0][1].body))).toEqual({
    target_id: targetId,
    event_id: eventId,
    recommendation_id: recommendationId,
    request_id: grantId,
    message: "想聊插画",
  });
  expect(receipt.href).toBe("/inbox?tab=outgoing&grant_id=" + grantId);
  expect(receipt.label).toContain("已发送");
});
test("反向回执直接回到本人收到的原请求，不发送或代替同意", async () => {
  const calls = respond({ id: grantId, status: "incoming", already_sent: true });
  const receipt = await deliver(source, "交流下", grantId, signal);
  expect(receipt.href).toBe("/inbox?tab=incoming&grant_id=" + grantId);
  expect(receipt.label).not.toContain("已发送");
  expect(calls.map(([, options]) => options.method)).toEqual(["POST"]);
});
test("旧服务反向请求引导本人处理，不能代替同意", async () => {
  const calls = respond(
    Response.json({ error: { code: "conflict", message: "对方已向你发出请求" } }, { status: 409 }),
    { ...inbox, incoming: [{ id: grantId, requesterId: targetId, status: "pending" }] },
  );
  expect(await deliver(source, "交流下", grantId, signal)).toMatchObject({
    href: "/inbox?tab=incoming&grant_id=" + grantId,
  });
  expect(calls.map(([, options]) => options.method)).toEqual(["POST", "GET"]);
});
test("不确定状态只做查询，不自动重发，不拿其他人的回执报成功", async () => {
  const calls = respond(new Error("断开"), {
    ...inbox,
    outgoing: [{ id: grantId, targetId: eventId, status: "pending" }],
  });
  await expect(deliver(source, "交流下", grantId, signal)).rejects.toThrow();
  expect(calls.map(([, options]) => options.method)).toEqual(["POST", "GET"]);
});
test("未填、超长以及含联系方式的理由都不能发出", async () => {
  const calls = respond();
  for (const message of ["  ", "x".repeat(501), "请联系 fictional@example.invalid"])
    await expect(deliver(source, message, grantId, signal)).rejects.toThrow();
  expect(calls).toHaveLength(0);
});
test("未发布画像也可直接读取和处理，本人忽略与同意分别传明确动作", async () => {
  const calls = respond(
    inbox,
    { id: grantId, status: "ignored" },
    { id: grantId, status: "accepted" },
  );
  await list(signal);
  await decide(grantId, "ignored", signal);
  await decide(grantId, "accepted", signal);
  expect(calls.map(([path, options]) => [path, options.method])).toEqual([
    ["/api/contacts/inbox", "GET"],
    ...Array(2).fill(["/api/contacts/requests/" + grantId, "PATCH"]),
  ]);
  expect(calls.slice(1).map(([, options]) => JSON.parse(String(options.body)))).toEqual([
    { decision: "ignored" },
    { decision: "accepted" },
  ]);
  expect(calls.every(([, options]) => options.signal && options.cache === "no-store")).toBe(true);
});
test("没有回答、没聊、聊了没帮助、聊了有帮助分别保留，只更新同一场的同一条介绍", async () => {
  const answers = ["unknown", "not_met", "not_helpful", "helpful", "unknown"] as const;
  const calls = respond(...answers.map((answer) => ({ answer })));
  for (const [i, answer] of answers.entries()) {
    expect(await meeting({ eventId, grantId }, signal, i === 0 ? undefined : answer)).toBe(answer);
    expect(calls[i][0]).toBe(`/api/match/events/${eventId}/meetings/${grantId}`);
    expect(calls[i][1].method).toBe(i === 0 ? "GET" : "PUT");
    if (i !== 0) expect(JSON.parse(String(calls[i][1].body))).toEqual({ answer });
  }
});
test("错误的反馈值不会默认成未见过或已聊", async () => {
  respond({ answer: "yes" }, { answer: "unknown" });
  await expect(meeting({ eventId, grantId }, signal)).rejects.toThrow();
  await expect(meeting({ eventId, grantId }, signal, "helpful")).rejects.toThrow();
});

test("非推荐入口仍有场次和对象，不伪造推荐号", async () => {
  const direct = { eventId, targetId };
  const calls = respond(
    { brief: { id: targetId, name: peer.name } },
    { id: grantId, status: "accepted", already_sent: true },
  );
  expect(await loadTarget(direct, signal)).toMatchObject({ name: peer.name });
  const result = await deliver(direct, "谈谈你的作品", grantId, signal);
  expect(result.href).toBe("/inbox?tab=contacts&grant_id=" + grantId);
  expect(calls[0][0]).toBe(`/api/match/people/${targetId}?event_id=${eventId}`);
  const body = JSON.parse(String(calls[1][1].body));
  expect(body).toMatchObject({ target_id: targetId, event_id: eventId });
  expect(body).not.toHaveProperty("recommendation_id");
});
test("答复权限不足与已撤回的推荐不发起第二次请求", async () => {
  const failure = () =>
    Response.json({ error: { code: "forbidden", message: "资格已变化" } }, { status: 403 });
  const calls = respond(failure(), failure());
  await expect(decide(grantId, "accepted", signal)).rejects.toMatchObject({ code: "forbidden" });
  await expect(deliver(source, "聊聊", grantId, signal)).rejects.toMatchObject({
    code: "forbidden",
  });
  expect(calls.map(([, request]) => request.method)).toEqual(["PATCH", "POST"]);
});
test("回执丢失后查询到其他场次的有效连接，仅定位连接，不冒充本场刚发送", async () => {
  const calls = respond(new Error("连接中断"), {
    ...inbox,
    contacts: [{ user_id: targetId, grant_id: grantId }],
  });
  expect(await deliver(source, "交流下", grantId, signal)).toMatchObject({
    href: "/inbox?tab=contacts&grant_id=" + grantId,
  });
  expect(calls).toHaveLength(2);
});
