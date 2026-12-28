import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiFailure } from "@jiaoji/api-client";
import type { DiscoveryPerson, PersonDetail } from "@jiaoji/schema";
import { detailFor } from "../src/discover/requests";
import { prepareMessage } from "../src/person-access";
import {
  acceptRequest,
  appendRequest,
  emptyRequest,
  sendRequest,
  swipeSource,
} from "../src/swipe/requests";
import { accessFailure } from "../src/swipe/access";
import { failed, sent } from "../src/swipe/result";

vi.mock("../src/discover/requests", () => ({ detailFor: vi.fn() }));
const person: DiscoveryPerson = {
  id: randomUUID(),
  display_name: "乔木",
  kind: "help",
  reason: "能帮忙核对供电",
  recommendation_id: randomUUID(),
};
const event = randomUUID();
const grant = randomUUID();
const source = swipeSource(event, person);
const detail: PersonDetail = {
  brief: source.person,
  facts: [],
  page: {
    schemaVersion: 2,
    scope: "global",
    owner: { displayName: "乔木", handle: "qiao" },
    layout: {
      template: "manual",
      theme: { name: "default", cover: "grid", accent: "#5b3df5" },
      blocks: [],
    },
    facts: [],
    meta: { view: "event", publishedNo: 1 },
  },
};
const signal = new AbortController().signal;
const fetcher = vi.fn();
const load = vi.mocked(detailFor);
beforeEach(() => {
  vi.stubGlobal("fetch", fetcher.mockReset());
  load.mockReset().mockResolvedValue(detail);
});
afterEach(() => vi.unstubAllGlobals());

it("空请求仅携带本场、原人、推荐号和独立请求号，没有把事实或理由交给联系方式服务", async () => {
  const attempt = emptyRequest();
  fetcher.mockResolvedValueOnce(
    Response.json({ status: "pending", id: grant, already_sent: false }),
  );
  const result = await sendRequest(event, person, attempt, signal);
  expect(load).toHaveBeenCalledExactlyOnceWith(event, person, signal);
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(
    "/api/contacts/requests",
    expect.objectContaining({ method: "POST" }),
  );
  expect(JSON.parse(fetcher.mock.calls[0]![1].body)).toEqual({
    message: "",
    request_id: attempt.id,
    recommendation_id: person.recommendation_id,
    target_id: person.id,
    event_id: event,
  });
  expect(sent(person, result, false).action?.panel).toMatchObject({
    mode: "append",
    id: grant,
    advance: false,
  });
  expect(emptyRequest().id).not.toBe(attempt.id);
});

it("先写再发后不再出现补句入口，只有白纸请求能补一次", async () => {
  const attempt = prepareMessage("想聊聊省电模式。");
  fetcher.mockResolvedValueOnce(
    Response.json({ status: "pending", id: grant, already_sent: false }),
  );
  const result = await sendRequest(event, person, attempt, signal);
  expect(JSON.parse(fetcher.mock.calls[0]![1].body).message).toBe("想聊聊省电模式。");
  expect(sent(person, result, true).action).toBeUndefined();
  expect(sent(person, { ...result, already_sent: true }, false).action).toBeUndefined();
});

it("双方同时发起收到 incoming 时不代替用户交换，明确同意后才 PATCH 原来的请求", async () => {
  fetcher
    .mockResolvedValueOnce(Response.json({ status: "incoming", id: grant, already_sent: true }))
    .mockResolvedValueOnce(Response.json({ status: "accepted", id: grant }));
  const result = await sendRequest(event, person, emptyRequest(), signal);
  expect(result).toMatchObject({
    status: "incoming",
    id: grant,
    href: "/inbox?tab=incoming&grant_id=" + grant,
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
  await acceptRequest(source, result.id, signal);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(load).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[1]![0]).toBe("/api/contacts/requests/" + grant);
  expect(fetcher.mock.calls[1]![1].method).toBe("PATCH");
  expect(JSON.parse(fetcher.mock.calls[1]![1].body)).toEqual({ decision: "accepted" });
});

it("补一句沿用原请求，不重发新申请，拒绝空白和联系信息", async () => {
  for (const note of ["   ", "写信给 test@example.invalid", "字".repeat(501)])
    await expect(appendRequest(source, grant, note, signal)).rejects.toMatchObject({
      code: "validation_failed",
    });
  expect(fetcher).not.toHaveBeenCalled();
  fetcher.mockResolvedValueOnce(Response.json({ id: grant, status: "pending" }));
  await appendRequest(source, grant, " 聊聊电源板 ", signal);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0]![0]).toBe("/api/contacts/requests/" + grant);
  expect(JSON.parse(fetcher.mock.calls[0]![1].body)).toEqual({
    action: "append",
    message: "聊聊电源板",
  });
});

it.each(["forbidden", "not_found", "gone"] as const)(
  "核对时权限变化 %s 不发出、补句或交换",
  async (code) => {
    load.mockRejectedValue(new ApiFailure(code, "无权"));
    await expect(sendRequest(event, person, emptyRequest(), signal)).rejects.toThrow();
    await expect(appendRequest(source, grant, "你好", signal)).rejects.toThrow();
    await expect(acceptRequest(source, grant, signal)).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  },
);

it("写开场、补一句和确认反向请求时，临时核对失败不触发任何提交", async () => {
  load.mockRejectedValue(new ApiFailure("unavailable", "暂时无法读取画像"));
  for (const post of [
    () => sendRequest(event, person, prepareMessage("一起聊聊？"), signal),
    () => appendRequest(source, grant, "聊聊路线", signal),
    () => acceptRequest(source, grant, signal),
  ])
    await expect(post()).rejects.toMatchObject({
      message: expect.stringContaining("暂时无法核对"),
    });
  expect(fetcher).not.toHaveBeenCalled();
  expect(failed(person, new ApiFailure("not_found", "已失效")).text).not.toContain(
    person.display_name,
  );
});

it("同场对同一个人的重发次数耗尽，无留言和附留言都不能继续试发", () => {
  const error = new ApiFailure("resend_limit_reached", "无其他详情");
  const notice = failed(person, error);
  expect(notice).toEqual({ text: expect.stringContaining("重发请求的次数已用完"), problem: true });
  expect(accessFailure(error, "compose", true)).toEqual({ phase: "limited", message: notice.text });
});

it("回顾不发新请求", async () => {
  expect(() => sendRequest(event, { ...person, kind: "review" }, emptyRequest(), signal)).toThrow();
  expect(load).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
});

it("请求配额用完可直接给原人写一句；无法确认送达时提示先查收件箱", () => {
  const quota = failed(person, new ApiFailure("rate_limited", "不可用"));
  expect(quota.text).toContain("无留言请求已用完");
  expect(quota.action?.panel).toEqual({ mode: "compose", person, advance: false });
  const network = failed(person, new ApiFailure("network", "内部详情"));
  expect(network.href).toBe("/inbox?tab=outgoing");
  expect(network.text).not.toContain("内部详情");
  expect(network.action).toBeUndefined();
});
