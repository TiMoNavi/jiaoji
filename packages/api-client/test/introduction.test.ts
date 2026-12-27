import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { ApiFailure, sendIntroductionRequest } from "../src";

afterEach(() => {
  vi.unstubAllGlobals();
});

const target = randomUUID();
const options = {
  event_id: randomUUID(),
  recommendation_id: randomUUID(),
  request_id: randomUUID(),
};
const note = "想请教如何记录河岸鸟鸣。";

it("本人发送只带原场次、来源和操作编号，原样收到重放结果", async () => {
  const result = { id: randomUUID(), status: "pending", already_sent: true };
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json(result));
  vi.stubGlobal("fetch", request);
  const controller = new AbortController();
  await expect(sendIntroductionRequest(target, note, options, controller.signal)).resolves.toEqual(
    result,
  );
  const [path, init] = request.mock.calls[0]!;
  expect(path).toBe("/api/contacts/requests");
  expect(init).toMatchObject({ method: "POST", signal: controller.signal });
  expect(JSON.parse(String(init?.body))).toEqual({ target_id: target, message: note, ...options });
});

it("反向申请保留冲突错误；超时和服务端未返回有效回执时不能声称已发送", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ error: { code: "conflict", message: "请在收件箱中处理" } }, { status: 409 }),
    )
    .mockRejectedValueOnce(new Error("通信失败"))
    .mockResolvedValueOnce(Response.json({ status: "accepted" }));
  vi.stubGlobal("fetch", request);
  const send = () => sendIntroductionRequest(target, note, options);
  await expect(send()).rejects.toMatchObject({ code: "conflict", message: "请在收件箱中处理" });
  await expect(send()).rejects.toMatchObject({ code: "network" });
  await expect(send()).rejects.toBeInstanceOf(ApiFailure);
  expect(request.mock.calls).toHaveLength(3);
  expect(request.mock.calls[0]![1]?.signal).toBeInstanceOf(AbortSignal);
});
