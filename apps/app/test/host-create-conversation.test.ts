import { afterEach, expect, it, vi } from "vitest";
import { ApiFailure } from "@jiaoji/api-client";
import {
  answerProposal,
  previewFor,
} from "../../../packages/features/event/src/create-event/conversation";

import { saved } from "./host-create-sample";

const conversation = "c36d8fdf-1e32-4a14-ae38-94cba8585726";
const event = saved.id;
const change = "a01641c0-30ac-48b5-b779-55d068801124";
const preview = { ...saved, pending: { id: change, edit: { kind: "casual" } } };

function intercept() {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  return request;
}

afterEach(() => vi.unstubAllGlobals());

it("无草稿、无权限和暂时失败分开处理，重试读原对话", async () => {
  const failure = (status: number, code: string) =>
    Response.json({ error: { code, message: "暂时不能打开" } }, { status });
  const request = intercept()
    .mockResolvedValueOnce(failure(404, "not_found"))
    .mockResolvedValueOnce(failure(403, "forbidden"))
    .mockResolvedValueOnce(failure(503, "unavailable"))
    .mockResolvedValueOnce(Response.json(preview));
  const read = () => previewFor(conversation, new AbortController().signal);
  expect(await read()).toBeNull();
  await expect(read()).rejects.toMatchObject({ code: "forbidden" });
  await expect(read()).rejects.toThrow(ApiFailure);
  expect(await read()).toEqual(preview);
  for (const [url, options] of request.mock.calls) {
    expect(url).toBe("/api/events/by-conversation/" + conversation);
    expect(options).toMatchObject({ method: "GET", signal: expect.any(AbortSignal) });
  }
});

it.each([true, false])("确认或放弃只处理本次建议 %s，不调用发布", async (apply) => {
  const request = intercept().mockResolvedValueOnce(Response.json(saved));
  expect(await answerProposal(event, conversation, change, apply)).toEqual(saved);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(
    `/api/events/${event}/conversation/${conversation}/review`,
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ id: change, apply }),
      signal: expect.any(AbortSignal),
    }),
  );
});
