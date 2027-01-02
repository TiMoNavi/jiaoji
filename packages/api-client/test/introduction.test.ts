import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import {
  ApiFailure,
  sendIntroductionRequest,
  changeIntroductionRequest,
  decideIntroductionRequest,
} from "../src";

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

it("先放着保留待处理状态，不替用户拒绝或同意", async () => {
  const id = randomUUID();
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id, status: "pending" }));
  vi.stubGlobal("fetch", request);
  await expect(changeIntroductionRequest(id, { action: "defer" })).resolves.toEqual({
    id,
    status: "pending",
  });
  expect(JSON.parse(String(request.mock.calls[0]![1]?.body))).toEqual({ action: "defer" });
});

it("空留言右滑遇到反向请求只收到对方的编号，不自动同意也不补发", async () => {
  const incoming = { id: randomUUID(), status: "incoming", already_sent: true };
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(incoming))
    .mockResolvedValueOnce(Response.json({ ...incoming, already_sent: false }));
  vi.stubGlobal("fetch", request);
  await expect(sendIntroductionRequest(target, "", options)).resolves.toEqual(incoming);
  expect(request).toHaveBeenCalledOnce();
  expect(JSON.parse(String(request.mock.calls[0]![1]?.body))).toEqual({
    target_id: target,
    message: "",
    ...options,
  });
  await expect(sendIntroductionRequest(target, "", options)).rejects.toMatchObject({
    code: "network",
  });
});

it("撤回、补一句和接收决定都只提交这条请求需要的字段，严格核对回执", async () => {
  const id = randomUUID();
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ id, status: "pending" }))
    .mockResolvedValueOnce(Response.json({ id, status: "revoked" }))
    .mockResolvedValueOnce(Response.json({ id, status: "accepted" }))
    .mockResolvedValueOnce(Response.json({ id: randomUUID(), status: "ignored" }))
    .mockResolvedValueOnce(Response.json({ id, status: "accepted" }));
  vi.stubGlobal("fetch", request);
  await changeIntroductionRequest(id, { action: "append", message: "  " + note + " " });
  await changeIntroductionRequest(id, { action: "withdraw" });
  await decideIntroductionRequest(id, "accepted");
  await expect(decideIntroductionRequest(id, "ignored")).rejects.toMatchObject({ code: "network" });
  await expect(changeIntroductionRequest(id, { action: "withdraw" })).rejects.toMatchObject({
    code: "network",
  });
  expect(
    request.mock.calls.every(
      ([path, init]) =>
        path === "/api/contacts/requests/" + id && init?.method === "PATCH" && init.signal,
    ),
  ).toBe(true);
  expect(request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
    { action: "append", message: note },
    { action: "withdraw" },
    { decision: "accepted" },
    { decision: "ignored" },
    { action: "withdraw" },
  ]);
});

it("空白、超长留言和无效编号不写入，右滑额度耗尽提示服务端原因", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      Response.json(
        { error: { code: "rate_limited", message: "今天仍可附留言联系" } },
        { status: 429 },
      ),
    );
  vi.stubGlobal("fetch", request);
  for (const message of ["   ", "字".repeat(501)])
    await expect(
      changeIntroductionRequest(randomUUID(), { action: "append", message }),
    ).rejects.toThrow("500");
  await expect(changeIntroductionRequest("../", { action: "withdraw" })).rejects.toThrow(
    "重新打开",
  );
  expect(request).not.toHaveBeenCalled();
  await expect(sendIntroductionRequest(target, "", options)).rejects.toMatchObject({
    code: "rate_limited",
    message: "今天仍可附留言联系",
  });
});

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
