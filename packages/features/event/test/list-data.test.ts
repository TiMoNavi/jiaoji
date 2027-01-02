import { afterEach, expect, it, vi } from "vitest";
import type { EventSummary } from "@jiaoji/schema";
import { posterAction, readPoster } from "../src/list-data";

const item: EventSummary = {
  id: "76b47b40-8b52-4314-b0cc-85b5b21d04ec",
  title: "纸桥漫游会",
  starts_at: null,
  ends_at: null,
  location: "折纸室",
  status: "published",
  role: "member",
  state: "active",
  member_count: 12,
  code: "MAP234",
};
const signal = new AbortController().signal;

afterEach(() => {
  vi.unstubAllGlobals();
});

it("待审批只能查看进度，已入场和主办方各有自己的入口", () => {
  expect(posterAction({ ...item, state: "pending" })).toBe("查看进度");
  expect(posterAction(item)).toBe("进入活动");
  expect(posterAction({ ...item, role: "organizer" })).toBe("管理活动");
});

it("已发布海报按邀请码读取，草稿仅由主办方读取，出错保留重试机会", async () => {
  const fetch = vi.fn(async (_path: string, _options: RequestInit) =>
    Response.json({ info: { title: item.title }, settings: { poster_id: "aurora" } }),
  );
  vi.stubGlobal("fetch", fetch);
  expect(await readPoster(item, signal)).toMatchObject({ title: item.title, posterId: "aurora" });
  const draft = { ...item, status: "draft" as const, code: null };
  await readPoster({ ...draft, role: "organizer" }, signal);
  const calls = fetch.mock.calls;
  expect(calls.map(([path]) => path)).toEqual(["/api/invites/MAP234", "/api/events/" + item.id]);
  expect(calls.every(([, options]) => options.signal && options.method === "GET")).toBe(true);
  expect(await readPoster(draft, signal)).toBeUndefined();
  expect(await readPoster({ ...item, state: "removed" }, signal)).toBeUndefined();
  expect(calls).toHaveLength(2);
  fetch.mockRejectedValueOnce(new Error("断开"));
  await expect(readPoster(item, signal)).rejects.toThrow();
  expect(await readPoster(item, signal)).toMatchObject({ title: item.title });
});
