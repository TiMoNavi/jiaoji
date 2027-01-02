import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiFailure } from "@jiaoji/api-client";
import type { DiscoveryPerson, PersonDetail } from "@jiaoji/schema";
import { detailFor } from "../src/discover/requests";
import { prepareMessage, submitIntroduction } from "../src/person-access";
import { acceptRequest, appendRequest, requestProblem, swipeSource } from "../src/swipe/requests";
import { accessFailure } from "../src/swipe/access";
import { applicationPanel, sent } from "../src/swipe/result";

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

it("发送申请只携带本人理由和本次引用，不夹带双方的事实或推荐解释", async () => {
  const attempt = prepareMessage("想聊聊供电方案。");
  fetcher.mockResolvedValueOnce(
    Response.json({ status: "pending", id: grant, already_sent: false }),
  );
  const result = await submitIntroduction(source, attempt, signal);
  expect(load).toHaveBeenCalledExactlyOnceWith(event, person, signal);
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(
    "/api/contacts/requests",
    expect.objectContaining({ method: "POST" }),
  );
  expect(JSON.parse(fetcher.mock.calls[0]![1].body)).toEqual({
    message: attempt.message,
    request_id: attempt.id,
    recommendation_id: person.recommendation_id,
    target_id: person.id,
    event_id: event,
  });
  expect(sent(person, result).action?.panel).toMatchObject({
    appendId: grant,
  });
  expect(prepareMessage(attempt.message).id).not.toBe(attempt.id);
  expect(prepareMessage(attempt.message, attempt)).toBe(attempt);
});

it("带原文的新申请可以补一次，重放回执不重复显示补句入口", async () => {
  const attempt = prepareMessage("想聊聊省电模式。");
  fetcher.mockResolvedValueOnce(
    Response.json({ status: "pending", id: grant, already_sent: false }),
  );
  const result = await submitIntroduction(source, attempt, signal);
  expect(JSON.parse(fetcher.mock.calls[0]![1].body).message).toBe("想聊聊省电模式。");
  expect(sent(person, result).action?.panel.appendId).toBe(grant);
  expect(sent(person, { ...result, already_sent: true }).action).toBeUndefined();
});

it("双方同时发起收到 incoming 时不代替用户交换，明确同意后才 PATCH 原来的请求", async () => {
  fetcher
    .mockResolvedValueOnce(Response.json({ status: "incoming", id: grant, already_sent: true }))
    .mockResolvedValueOnce(Response.json({ status: "accepted", id: grant }));
  const result = await submitIntroduction(source, prepareMessage("想聊聊电源板"), signal);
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
    await expect(
      submitIntroduction(source, prepareMessage("想聊聊电源板"), signal),
    ).rejects.toThrow();
    await expect(appendRequest(source, grant, "你好", signal)).rejects.toThrow();
    await expect(acceptRequest(source, grant, signal)).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  },
);

it("写开场、补一句和确认反向请求时，临时核对失败不触发任何提交", async () => {
  load.mockRejectedValue(new ApiFailure("unavailable", "暂时无法读取画像"));
  for (const post of [
    () => submitIntroduction(source, prepareMessage("一起聊聊？"), signal),
    () => appendRequest(source, grant, "聊聊路线", signal),
    () => acceptRequest(source, grant, signal),
  ])
    await expect(post()).rejects.toMatchObject({
      message: expect.stringContaining("暂时无法核对"),
    });
  expect(fetcher).not.toHaveBeenCalled();
  expect(requestProblem(new ApiFailure("not_found", "已失效"))).not.toContain(person.display_name);
});

it("重发次数耗尽时没有空发选项", () => {
  const error = new ApiFailure("resend_limit_reached", "无其他详情");
  expect(requestProblem(error)).toContain("重发申请的次数已用完");
  expect(accessFailure(error, "compose", true)).toEqual({
    phase: "limited",
    message: requestProblem(error),
  });
});

it("回顾不发新请求", async () => {
  expect(applicationPanel({ ...person, kind: "review" })).toBeUndefined();
  expect(load).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
});

it("达到申请上限不能换途径发送，结果不确定时先查收件箱", () => {
  const quota = accessFailure(new ApiFailure("rate_limited", "不可用"), "compose", true);
  expect(quota).toMatchObject({
    phase: "limited",
    message: expect.stringContaining("今天在这场活动的申请次数已用完"),
  });
  const error = new ApiFailure("network", "内部详情");
  expect(requestProblem(error)).toContain("先在收件箱核对");
  expect(requestProblem(error)).not.toContain("内部详情");
});

it("各种入口传来的空理由都不能发出", async () => {
  await expect(
    submitIntroduction(source, { id: randomUUID(), message: "  " }, signal),
  ).rejects.toMatchObject({ code: "validation_failed" });
  expect(fetcher).not.toHaveBeenCalled();
  expect(load).not.toHaveBeenCalled();
});
