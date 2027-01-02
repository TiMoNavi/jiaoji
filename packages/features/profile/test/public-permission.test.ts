import { randomUUID } from "node:crypto";
import type * as React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PreviewAccount } from "../src/preview-account";
import { type DraftView, useProfilePublisher } from "../src/use-draft";

// 模拟同一份草稿的连续渲染，保留勾选状态。发布、编号和身份复核走原流程。
const page = vi.hoisted(() => ({
  owner: undefined as PreviewAccount | undefined,
  target: undefined as unknown,
  states: [] as unknown[],
  index: 0,
  sending: { current: null as AbortController | null },
  beforePublish: vi.fn(),
}));

vi.mock("react", async (original) => ({
  ...(await original<typeof React>()),
  useMemo: (create: () => unknown) => (page.target ??= create()),
  useEffect: vi.fn(),
  useRef: () => page.sending,
  useState: () => {
    const index = page.index++;
    return [page.states[index] ?? null, (value: unknown) => (page.states[index] = value)];
  },
}));
vi.mock("../src/preview-owner", () => ({
  usePreviewOwner: () => page.owner,
  PreviewOwner: vi.fn(),
}));
vi.mock("../src/match-consent", () => ({
  useMatchConsent: () => ({ ready: true, beforePublish: page.beforePublish, reload: vi.fn() }),
}));
vi.mock("../src/use-summaries", () => ({
  useSummaries: () => ({ confirmed: [], reset: vi.fn() }),
}));

function render() {
  page.index = 0;
  const id = page.owner!.id;
  return useProfilePublisher(id, {
    owner_id: id,
    draft_version: 7,
    published_no: null,
  } as DraftView);
}

beforeEach(() => {
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  page.owner = new PreviewAccount(randomUUID(), vi.fn());
  page.target = undefined;
  page.states = [];
  page.sending.current = null;
  page.beforePublish.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

function unavailableOnce() {
  const sent: { request_id: string; public_page: boolean }[] = [];
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (path === "/api/account/me") return Response.json({ id: page.owner!.id });
    if (path !== "/api/me/profile/publish" || init.method !== "POST") throw Error("意外请求");
    const body = JSON.parse(String(init.body));
    sent.push(body);
    if (sent.length === 1) {
      const error = { code: "unavailable", message: "模拟服务繁忙" };
      return Response.json({ error }, { status: 503 });
    }
    return Response.json({ ...body, published_no: 1, public_profile: null });
  });
  return sent;
}

it.each([true, false])("503 后清除公开授权，重新勾选 %s 决定是否沿用原编号", async (reselect) => {
  const sent = unavailableOnce();
  expect(render().publicPage).toBe(false);
  render().setPublicPage(true);
  expect(render().publicPage).toBe(true);
  await expect(render().publish()).rejects.toThrow("模拟服务繁忙");
  expect(render().publicPage).toBe(false);
  if (reselect) render().setPublicPage(true);
  await render().publish();
  expect(render().publicPage).toBe(false);
  expect(sent.map((body) => body.public_page)).toEqual([true, reselect]);
  expect(sent[0].request_id === sent[1].request_id).toBe(reselect);
});

it("推荐授权保存失败时也清除本次公开选择", async () => {
  const sent = unavailableOnce();
  page.beforePublish.mockRejectedValueOnce(new Error("未能保存推荐选择"));
  render().setPublicPage(true);
  await expect(render().publish()).rejects.toThrow("未能保存推荐选择");
  expect(render().publicPage).toBe(false);
  expect(sent).toHaveLength(0);
});
