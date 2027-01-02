import { afterEach, expect, it, vi } from "vitest";
import { EventCreate, EventTemplateId, type EventSuggestion } from "@jiaoji/schema";
import {
  startDraft,
  submitDraft,
  suggestCopy,
  proposal,
  templateValues,
  templates,
} from "../../../packages/features/event/src/create-event/builder";
import { checkForm, toFormState } from "../../../packages/features/event/src/form-state";

import { saved } from "./host-create-sample";

const samples = [
  ["hackathon", "hackathon", "approval", "日程、签到、组队 → 项目看板 → 比赛"],
  ["academy", "custom", "roster", "日程、签到"],
  ["sharing_session", "sharing_session", "open", "签到、广场提问"],
  ["academic", "academic", "approval", "日程 → 分场签到"],
  ["forum", "forum", "approval", "日程、签到"],
  ["casual", "casual", "open", "签到"],
  ["custom", "custom", "open", "自选现场板块"],
] as const;

const edit = { title: "青苇创作夜", location: "青苇工坊" };
const suggestion: EventSuggestion = {
  title: "纸桥漫游会",
  subtitle: "沿着河堤搭一座纸桥",
  description: "把纸桥模型放在一起，看谁的承重更好。",
  keywords: ["折纸", "设计"],
  kind: "casual",
  audience: "手作爱好者",
};

function intercept() {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  return request;
}

afterEach(() => vi.unstubAllGlobals());

it("每份模板都能选，学院和自定义不混用", () => {
  expect(Object.keys(templates).sort()).toEqual([...EventTemplateId.options].sort());
});

it.each(samples)("从 %s 模板保存只建草稿，不触发发布", async (template, kind, policy, boards) => {
  const request = intercept().mockResolvedValueOnce(Response.json(saved));
  const operation = startDraft(template);
  await submitDraft(operation, { ...edit, ...templateValues(template) });
  expect(request).toHaveBeenCalledTimes(1);
  const [url, options] = request.mock.calls[0]!;
  expect([url, options?.method]).toEqual(["/api/events", "POST"]);
  expect(options?.signal).toBeInstanceOf(AbortSignal);
  const body = EventCreate.parse(JSON.parse(String(options?.body)));
  expect(body).toMatchObject({ ...edit, template_id: template, kind, join_policy: policy });
  expect(templates[template].boards).toBe(boards);
});

it("手动选择的报名方式优先，起草仅写文案，时间地点和模板可保留", () => {
  const form = {
    ...toFormState(null),
    ...edit,
    ...templateValues("academy"),
    join_policy: "approval",
    starts: "2031-03-22T10:30",
    ...suggestCopy(suggestion),
  } as const;
  expect(checkForm(form).edit).toMatchObject({
    kind: "custom",
    title: suggestion.title,
    keywords: suggestion.keywords,
    join_policy: "approval",
    starts_at: "2031-03-22T10:30:00+08:00",
    location: edit.location,
  });
});

it("起草失败仍可手填，第二次成功也只拿建议", async () => {
  const request = intercept()
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(Response.json(suggestion));
  await expect(proposal("  纸桥  ")).rejects.toThrow(/网络/);
  expect(checkForm({ ...toFormState(null), ...edit }).edit).toMatchObject(edit);
  expect(await proposal("  纸桥  ")).toEqual(suggestion);
  expect(request.mock.calls.map(([path]) => path)).toEqual([
    "/api/events/ai-draft",
    "/api/events/ai-draft",
  ]);
  expect(request.mock.calls[1]?.[1]).toMatchObject({
    method: "POST",
    body: JSON.stringify({ idea: "纸桥" }),
    signal: expect.any(AbortSignal),
  });
});

it("返回内容不完整不写进表单", async () => {
  intercept().mockResolvedValueOnce(Response.json({ title: "缺少其他字段" }));
  await expect(proposal("纸桥")).rejects.toThrow(/起草/);
});

it("超时按原操作重试，期间修改的字段补到原草稿，背景保存失败也不重建", async () => {
  const request = intercept()
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(Response.json(saved))
    .mockResolvedValueOnce(Response.json(saved))
    .mockResolvedValueOnce(Response.json(saved));
  const operation = startDraft("custom");
  await expect(submitDraft(operation, edit)).rejects.toThrow(/网络/);
  const revised = { ...edit, title: "青苇手作展" };
  await submitDraft(operation, revised);
  await submitDraft(operation, revised);
  expect(request).toHaveBeenCalledTimes(3);
  await submitDraft(operation, { ...revised, capacity: 128 });
  const calls = request.mock.calls;
  expect(calls.map(([path, options]) => [path, options?.method])).toEqual([
    ["/api/events", "POST"],
    ["/api/events", "POST"],
    ["/api/events/" + saved.id, "PATCH"],
    ["/api/events/" + saved.id, "PATCH"],
  ]);
  const bodies = calls.map(([, options]) => JSON.parse(String(options?.body)));
  expect(bodies[0].request_id).toBe(bodies[1].request_id);
  expect(bodies[2]).toEqual({ title: revised.title });
  expect(bodies[3]).toEqual({ capacity: 128 });
});

it("重试时如果活动已发布，不会把未确认的本地改动直接写进公开页", async () => {
  const request = intercept()
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(Response.json({ ...saved, status: "published", code: "MAP234" }));
  const operation = startDraft("custom");
  await expect(submitDraft(operation, edit)).rejects.toThrow(/网络/);
  await expect(submitDraft(operation, { ...edit, title: "待核对" })).rejects.toThrow(/已发布/);
  expect(request).toHaveBeenCalledTimes(2);
});

it("不完整的保存回执不能跳转，也不能换掉原操作编号", async () => {
  const request = intercept()
    .mockResolvedValueOnce(Response.json({ ...saved, id: "" }))
    .mockResolvedValueOnce(Response.json(saved));
  const operation = startDraft("custom");
  await expect(submitDraft(operation, edit)).rejects.toThrow(/完整/);
  expect(await submitDraft(operation, edit)).toEqual(saved);
  const [first, second] = request.mock.calls;
  expect(first?.[1]?.body).toEqual(second?.[1]?.body);
  expect(request).toHaveBeenCalledTimes(2);
});

it("不清空写到一半的安排或亮点，也不悄悄截掉关键词和非法人数", () => {
  const changes = [
    { agenda: [{ time: "周六上午", title: "" }] },
    { highlights: [{ title: "", text: "展示纸桥" }] },
    { keywords: "河岸 漫游 模型 设计 插画" },
    { capacity: "1.5" },
    { starts: "2031-01-10T12:00", ends: "2031-01-10T10:00" },
  ];
  for (const fields of changes) {
    const result = checkForm({ ...toFormState(null), ...fields });
    expect(result.edit).toBeNull();
    expect(result.problem).toBeTruthy();
  }
});
