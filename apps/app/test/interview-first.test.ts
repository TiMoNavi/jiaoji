import { afterEach, expect, it, vi } from "vitest";
import type { EventSummary, ProfileFirstStep } from "@jiaoji/schema";
import { interviewEvent, loadFirstStep, opening, saveFirstStep } from "../lib/interview-first";
import {
  answerChange,
  nextSteps,
  openStep,
  profileGaps,
  restoreSteps,
} from "../lib/interview-plan";
import type { DraftView } from "@jiaoji/feature-profile/use-draft";
import { readSelection, saveSelection } from "../lib/interview-sources";
import { rememberProfileReturn } from "../lib/assistant-return";

const first = "234a7cc0-9c7f-4692-b6e0-5e6f89e75a8e";
const second = "8dfc075d-30b5-4d3d-a5ac-3e2b78853aae";
const user = "bfd3c668-59d0-4958-bf7c-84ed15b7c99a";
const sheet: ProfileFirstStep = {
  next: "materials",
  prompt: "交材料",
  draft_version: 0,
  display_name: "林禾",
  offer: null,
  interest: null,
  state: "empty",
  evidence: [],
  materials: [],
  material_ids: null,
  materials_unavailable: false,
};
const blank = { profile: { owner: {}, facts: [] }, published_no: null } as unknown as DraftView;

function event(id: string): EventSummary {
  return {
    id,
    title: id === first ? "纸桥工坊" : "河岸创作夜",
    status: "published",
    role: "member",
    state: "active",
    member_count: 2,
    code: null,
    starts_at: null,
    ends_at: null,
    location: "创作间",
  };
}

const events = { organized: [], joined: [event(first), event(second)] };

afterEach(() => vi.unstubAllGlobals());

it("手填一次只提交本题，初次明确跳过资料只传空数组，后续不覆盖已选资料", () => {
  const page = {
    ...sheet,
    material_ids: [first],
    offer: { id: "f_7Kx2mP9q", text: "原有回答", confirmed: true },
  };
  expect(answerChange(sheet, "interest", "  城市散步 ")).toEqual({
    draft_version: 0,
    material_ids: [],
    interest: "城市散步",
  });
  expect(answerChange(page, "display_name", "知遥")).toEqual({
    draft_version: 0,
    display_name: "知遥",
  });
  expect(answerChange(page, "headline", "画一条路")).toEqual({
    draft_version: 0,
    headline: "画一条路",
  });
  expect(answerChange(page, "made", "路线图")).toEqual({ draft_version: 0, made: "路线图" });
  expect(answerChange(page, "part", "标注岔路")).toEqual({ draft_version: 0, part: "标注岔路" });
  expect(answerChange(page, "offer", " 校对 ", "skill")).toEqual({
    draft_version: 0,
    offer: { text: "校对", category: "skill" },
  });
  expect(() => answerChange(sheet, "made", " ")).toThrow("跳过");
});

it("每人每场只记步骤，直达核对优先，旧步骤或外部路径不能开启访谈", () => {
  expect(restoreSteps("photos", "welcome,sources,photos", false)).toEqual([
    "welcome",
    "sources",
    "photos",
  ]);
  expect(restoreSteps("quick", null, false)).toEqual(["welcome"]);
  expect(restoreSteps("//example.org", "welcome,chat", false)).toEqual(["welcome"]);
  expect(restoreSteps("chat", "welcome,sources,chat", true)).toEqual(["welcome", "review"]);
  expect(restoreSteps("chat", null, false)).toEqual(["welcome", "chat"]);
});

it("没有资料时只问缺项，兴趣路径可直达照片，无活动或本场已填过想找的人都不新增需要", () => {
  const ask = profileGaps(sheet, blank, true);
  expect(nextSteps(["welcome"], ask)).toEqual([
    "sources",
    "made",
    "part",
    "offer",
    "need",
    "photos",
    "review",
    "preview",
  ]);
  expect(nextSteps(["welcome", "interest"], ask)).toEqual(["need", "photos", "review", "preview"]);
  const noNeed = profileGaps(sheet, blank, false);
  expect(nextSteps(["welcome", "chat"], noNeed)).toEqual(["photos", "review", "preview"]);
  const editing = openStep(["welcome", "need", "photos", "review"], "need");
  expect(nextSteps(editing, ask)).toEqual(["review", "preview"]);
  expect(openStep(editing, "review").at(-1)).toBe("review");
});

it("已发布后再入场只核对旧内容，活动需要不会跨场带入", () => {
  const view = { ...blank, published_no: 2 };
  expect(nextSteps(["welcome"], profileGaps(sheet, view, true))).toEqual([
    "need",
    "review",
    "preview",
  ]);
  expect(nextSteps(["welcome"], profileGaps(sheet, view, false))).toEqual(["review", "preview"]);
  const previous = { id: "f_7Kx2mP9q", text: "手绘", confirmed: false };
  const page = { ...sheet, material_ids: [], made: previous, offer: previous };
  const partOnly = { ...sheet, material_ids: [], part: previous };
  const partialView = {
    ...blank,
    profile: { owner: {}, facts: [{ ...previous, data: {}, block: "projects" }] },
  } as unknown as DraftView;
  expect(profileGaps(partOnly, partialView, false)).toMatchObject({ made: true, part: false });
  expect(nextSteps(["welcome"], profileGaps(page, blank, false))).toEqual([
    "part",
    "photos",
    "review",
    "preview",
  ]);
});

it("仅访问本人首步接口，拒绝非法长度、版本回退和未知返回", async () => {
  const requestMock = vi.fn(async (_url: string, _args: RequestInit) => Response.json(sheet));
  vi.stubGlobal("fetch", requestMock);
  const input = answerChange(sheet, "interest", "城市散步");
  await expect(saveFirstStep({ ...input, display_name: "林".repeat(17) })).rejects.toThrow();
  expect(requestMock).not.toHaveBeenCalled();
  await expect(saveFirstStep({ ...input, draft_version: 1 })).rejects.toThrow("变化");
  const [path, request] = requestMock.mock.calls[0]!;
  expect(path).toBe("/api/me/profile/first-step");
  expect(request.method).toBe("PUT");
  expect(request.signal).toBeInstanceOf(AbortSignal);
  requestMock.mockResolvedValueOnce(Response.json({ draft_version: 1 }));
  await expect(saveFirstStep(input)).rejects.toThrow("核对");
});

it("显式选场的手填和材料读写都在同一场，场次不写入个人资料", async () => {
  const request = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ ...sheet, material_ids: [] }),
  );
  vi.stubGlobal("fetch", request);
  await loadFirstStep(AbortSignal.timeout(12000), second);
  await saveFirstStep(answerChange(sheet, "interest", "徒步"), second);
  const selected = await readSelection([], second);
  await saveSelection(selected, [], second);
  expect(request.mock.calls.map(([, req]) => req.method)).toEqual(["GET", "PUT", "GET", "PUT"]);
  for (const [path, req] of request.mock.calls) {
    expect(path).toBe("/api/me/profile/first-step?event_id=" + second);
    expect(String(req.body)).not.toContain(second);
  }
});

it("已结束的活动保留入口，不再用活动题目访谈", () => {
  const ended = { ...event(second), ends_at: "2020-01-01T00:00:00.000Z" };
  const selected = interviewEvent(
    { organized: [], joined: [event(first), ended] },
    new URLSearchParams({ event: second }),
  );
  expect(selected?.id).toBe(second);
  expect(opening(selected)).toContain("通用清单");
  expect(opening(selected)).not.toContain(ended.title);
});

it("选定第二场时绝不回退到第一场，已退出或参数重复时不展示同场预览", () => {
  expect(interviewEvent(events, new URLSearchParams())).toBeNull();
  expect(interviewEvent(events, new URLSearchParams({ event: second }))?.id).toBe(second);
  expect(interviewEvent(events, new URLSearchParams({ event: user }))).toBeNull();
  expect(
    interviewEvent(events, new URLSearchParams("event=" + second + "&event=" + first)),
  ).toBeNull();
  const pending = { ...event(second), state: "pending" as const };
  expect(
    interviewEvent(
      { ...events, joined: [event(first), pending] },
      new URLSearchParams({ event: second }),
    ),
  ).toBeNull();
});

it.each(["discover", "team", "talk", "history"])(
  "从 %s 进入，首场和非默认场均按原路记忆，移出则清空",
  (via) => {
    const setItem = vi.fn();
    const removeItem = vi.fn();
    vi.stubGlobal("sessionStorage", { setItem, removeItem });
    for (const id of [first, second, user]) {
      const search = "?from=find&event=" + id + "&via=" + via;
      vi.stubGlobal("window", { location: { pathname: "/chat", search } });
      const selected = interviewEvent(events, new URLSearchParams(search));
      rememberProfileReturn(user, selected?.id ?? "");
    }
    expect(removeItem).toHaveBeenCalledTimes(3);
    expect(setItem).toHaveBeenCalledTimes(2);
    for (const [index, id] of [first, second].entries()) {
      const target = JSON.parse(setItem.mock.calls[index]![1]);
      expect(target).toMatchObject({ userId: user, eventId: id });
      expect(target.path).toContain(id);
    }
  },
);

it("只用所选场标题启动，不注入示例身份、报名材料、本场需要或另一场名称", () => {
  const prompt = opening({ ...event(second), contact: "secret", need: "路演同伴" } as EventSummary);
  expect(prompt).toContain("河岸创作夜");
  expect(prompt).toContain("不外搜");
  expect(prompt).not.toMatch(/纸桥工坊|阿游|路演同伴|secret/);
});
