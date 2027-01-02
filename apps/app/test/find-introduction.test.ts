import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PersonBrief, PersonDetail } from "@jiaoji/schema";
import {
  loadAuthorized,
  prepareMessage,
  submitIntroduction,
} from "../../../packages/features/discovery/src/person-access";

const eventId = randomUUID();
const person: PersonBrief = {
  id: randomUUID(),
  recommendation_id: randomUUID(),
  name: "岛桥",
  tagline: "",
  tags: [],
  handle: "isle",
};
const detail: PersonDetail = {
  brief: person,
  facts: [],
  page: {
    schemaVersion: 2,
    scope: "global",
    owner: { displayName: person.name, handle: "isle" },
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
const fetcher = vi.fn(),
  load = vi.fn();
const source = { person, load, eventId };
const message = "想交流一下地图标注。";
beforeEach(() => {
  vi.stubGlobal("fetch", fetcher.mockReset());
  load.mockReset().mockResolvedValue(detail);
});
afterEach(() => vi.unstubAllGlobals());

it("打开与确认都按原场原推荐重新核对，只有明确提交才使用介绍接口", async () => {
  const result = await loadAuthorized(source);
  expect(result.page).toEqual(detail.page);
  expect(load).toHaveBeenNthCalledWith(1, person.id, person.recommendation_id, undefined);
  const attempt = prepareMessage(message);
  expect(fetcher).not.toHaveBeenCalled();
  const id = randomUUID();
  fetcher.mockResolvedValueOnce(Response.json({ id, status: "pending", already_sent: false }));
  const receipt = await submitIntroduction(source, attempt, signal);
  expect(load).toHaveBeenCalledTimes(2);
  expect(load).toHaveBeenNthCalledWith(2, person.id, person.recommendation_id, signal);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0]![0]).toEqual("/api/contacts/requests");
  expect(JSON.parse(fetcher.mock.calls[0]![1].body)).toEqual({
    event_id: eventId,
    target_id: person.id,
    recommendation_id: person.recommendation_id,
    request_id: attempt.id,
    message,
  });
  expect(receipt.href).toBe("/inbox?tab=outgoing&grant_id=" + id);
});

it.each([
  { ...detail, brief: { ...person, id: randomUUID() } },
  { ...detail, brief: { ...person, recommendation_id: randomUUID() } },
  { ...detail, brief: { ...person, recommendation_id: undefined } },
  { ...detail, page: undefined },
  { ...detail, page: { ...detail.page, scope: "event:" + randomUUID() } },
  { ...detail, page: { ...detail.page, meta: { view: "owner", publishedNo: 1 } } },
  { ...detail, page: { ...detail.page, owner: { handle: "other", displayName: "另一位" } } },
])("忽略主体、来源或权限不符的响应 %#，不发送", async (rejected) => {
  load.mockResolvedValue(rejected);
  await expect(submitIntroduction(source, prepareMessage(message), signal)).rejects.toMatchObject({
    code: "forbidden",
  });
  expect(fetcher).not.toHaveBeenCalled();
});

it("旧消息无推荐号或场次不明时无法提交", async () => {
  for (const invalid of [
    { ...source, person: { ...person, recommendation_id: undefined } },
    { ...source, eventId: undefined },
  ]) {
    await expect(
      submitIntroduction(invalid, prepareMessage(message), signal),
    ).rejects.toMatchObject({ code: "forbidden" });
  }
  expect(load).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
});
it("复核中退出立刻取消，迟到的资料不会触发请求", async () => {
  const controller = new AbortController();
  load.mockImplementationOnce(async () => {
    controller.abort();
    return detail;
  });
  await expect(
    submitIntroduction(source, prepareMessage(message), controller.signal),
  ).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
});
it("网络中断后复用同一请求号，已同意的申请跳转到对应联系人", async () => {
  const id = randomUUID();
  fetcher
    .mockRejectedValueOnce(new Error("network"))
    .mockResolvedValueOnce(Response.json({ id, status: "accepted", already_sent: true }));
  const attempt = prepareMessage(message);
  await expect(submitIntroduction(source, attempt, signal)).rejects.toMatchObject({
    code: "network",
  });
  const again = prepareMessage(message, attempt);
  expect(again.id).toBe(attempt.id);
  expect(prepareMessage("换一句", attempt).id).not.toBe(attempt.id);
  const receipt = await submitIntroduction(source, again, signal);
  expect(fetcher.mock.calls[1]![1].body).toBe(fetcher.mock.calls[0]![1].body);
  expect(receipt.href).toBe("/inbox?tab=contacts&grant_id=" + id);
});
it("空白和联系方式不能直接写进发给对方的介绍", () => {
  expect(() => prepareMessage(" " + String.fromCharCode(10))).toThrow();
  expect(() => prepareMessage("写信到 demo@example.test")).toThrow();
  expect(fetcher).not.toHaveBeenCalled();
});
it("同向已有申请时转到原申请，反向冲突不代替用户同意", async () => {
  const id = randomUUID();
  fetcher
    .mockResolvedValueOnce(Response.json({ status: "sent", id, already_sent: true }))
    .mockResolvedValueOnce(Response.json({ error: { code: "conflict" } }, { status: 409 }));
  const receipt = await submitIntroduction(source, prepareMessage(message), signal);
  expect(receipt.text).toContain("已发过");
  expect(receipt.href).toContain("tab=outgoing&grant_id=" + id);
  await expect(
    submitIntroduction(source, prepareMessage("想讨论这份作品。"), signal),
  ).rejects.toMatchObject({ code: "conflict" });
  expect(fetcher).toHaveBeenCalledTimes(2);
});
