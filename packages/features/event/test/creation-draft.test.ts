import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { defaultTemplateId } from "@jiaoji/schema";
import { toFormState } from "../src/form-state";
import { startDraft, submitDraft, suggestCopy, updateEvent } from "../src/create-event/builder";
import { originalCopy, reviewedCopy } from "../src/create-event/suggestion";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("仅采用核对过的介绍字段，保留原来填写的事实、关键词和报名设置", () => {
  const initial = {
    ...toFormState(null),
    title: "原名",
    keywords: "手绘 折纸",
    description: "原来介绍",
    location: "展厅",
    starts: "2030-09-21T09:00",
    capacity: "45",
    fee: "免费",
    join_policy: "approval" as const,
  };
  const fields = reviewedCopy(initial, {
    title: "纸桥",
    location: "改地点",
    capacity: "200",
    fee: "收费",
    join_policy: "open",
    starts_at: "明天",
  });
  expect({ ...initial, ...suggestCopy(fields) }).toEqual({ ...initial, title: "纸桥" });
});

it("旧起草建议在核对表里区分标签原句、已去联系方式的办场原话和建议", () => {
  const idea =
    "活动名：星灯工坊。一句话介绍：把夜空折进纸灯。活动简介：带一张彩纸来，和大家一起折一盏星星灯。";
  expect(originalCopy(idea, "description", "带一张彩纸来，和大家一起折一盏星星灯。")).toBe(true);
  expect(originalCopy(idea, "subtitle", "把夜空折进纸灯")).toBe(true);
  expect(originalCopy(idea, "title", "把夜空折进纸灯")).toBe(false);
  expect(originalCopy(idea, "description", "大家一起折一盏星星灯")).toBe(false);
  expect(
    originalCopy("办一场交流会，联系我 sample@example.invalid", "description", "办一场交流会"),
  ).toBe(true);
});

it("建场、超时重试和修改都把确认时的原账号交给服务端复核", async () => {
  const owner = randomUUID();
  const request = vi.fn<typeof fetch>().mockRejectedValue(new Error("本地模拟断线"));
  vi.stubGlobal("fetch", request);
  const operation = startDraft(defaultTemplateId);
  const edit = { title: "星灯工坊" };
  for (let attempt = 0; attempt < 2; attempt++)
    await expect(submitDraft(operation, edit, owner)).rejects.toThrow();
  await expect(updateEvent(randomUUID(), edit, owner)).rejects.toThrow();
  expect(request.mock.calls.map(([, init]) => init?.method)).toEqual(["POST", "POST", "PATCH"]);
  for (const [, init] of request.mock.calls) {
    const input = JSON.parse(String(init?.body));
    expect(input.expected_user_id).toBe(owner);
    if (init?.method === "POST") expect(input.request_id).toBe(operation.request_id);
  }
});
