import { afterEach, expect, it, vi } from "vitest";
import type { EventSummary, ProfileFirstStep } from "@jiaoji/schema";
import {
  firstStage,
  interviewEvent,
  loadFirstStep,
  opening,
  quickChange,
  quickFields,
  saveFirstStep,
} from "../lib/interview-first";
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
const blank = quickFields(sheet);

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

it("第一步只有本人明确略过才提交空材料，快填不携带本场需要或报名信息", () => {
  const fields = { ...blank, name: " 河岸 ", offer: " 画图 ", need: "找队友", otherEvent: second };
  expect(quickChange(sheet, fields)).toEqual({
    draft_version: 0,
    display_name: "河岸",
    offer: { text: "画图" },
    material_ids: [],
  });
  expect(quickChange(sheet, { ...blank, interest: " 城市散步 " })).toMatchObject({
    interest: "城市散步",
  });
  expect(() => quickChange(sheet, blank)).toThrow("写一件");
});

it("手填的一句话单独保存，不从供给推断，留空仍可只填兴趣", () => {
  const fields = { ...blank, offer: "给步行地图配色", headline: "  我为社区画地图。  " };
  expect(quickChange(sheet, fields)).toEqual({
    draft_version: 0,
    material_ids: [],
    display_name: sheet.display_name,
    offer: { text: fields.offer },
    headline: "我为社区画地图。",
  });
  expect(quickChange(sheet, { ...blank, interest: "散步", headline: " " })).toEqual({
    draft_version: 0,
    material_ids: [],
    display_name: sheet.display_name,
    interest: "散步",
  });
  expect(() => quickChange(sheet, { ...blank, headline: fields.headline })).toThrow("写一件");
});

it("补写不会覆盖已选材料或已确认的帮助，清空旧内容用显式空值", () => {
  const page: ProfileFirstStep = {
    ...sheet,
    material_ids: [second],
    offer: { id: "f_7Kx2mP9q", text: "画路线", category: "skill", confirmed: true },
  };
  expect(quickChange(page, { ...quickFields(page), name: "知遥" })).toEqual({
    draft_version: 0,
    display_name: "知遥",
  });
  expect(quickChange(page, { ...blank, interest: "散步" })).toEqual({
    draft_version: 0,
    display_name: "林禾",
    offer: null,
    interest: "散步",
  });
});

it("仅访问本人首步接口，拒绝非法长度、版本回退和未知返回", async () => {
  const requestMock = vi.fn(async (_url: string, _args: RequestInit) => Response.json(sheet));
  vi.stubGlobal("fetch", requestMock);
  const input = quickChange(sheet, { ...blank, interest: "城市散步" });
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

it("续做只读允许的步骤，无记录先邀请交材料，已聊过的不重问", () => {
  expect(firstStage(sheet, null, false)).toBe("quick");
  expect(firstStage({ ...sheet, next: "interview" }, null, false)).toBe("chat");
  expect(firstStage(sheet, null, true)).toBe("chat");
  expect(firstStage(sheet, "photos", true)).toBe("photos");
  expect(firstStage(sheet, "//other-site", false)).toBe("quick");
});

it("显式选场的快填和材料读写都在同一场，场次不写入个人资料", async () => {
  const request = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ ...sheet, material_ids: [] }),
  );
  vi.stubGlobal("fetch", request);
  await loadFirstStep(AbortSignal.timeout(12000), second);
  await saveFirstStep(quickChange(sheet, { ...blank, interest: "徒步" }), second);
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
