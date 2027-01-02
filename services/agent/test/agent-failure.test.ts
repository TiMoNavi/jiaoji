import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { createLibreChat } from "../src/librechat";
import { createLibreChatAgents } from "../src/librechat-agents";
import { runTurn, type Turn, type TurnRuntime } from "../src/turn";

const baseUrl = "https://chat.example.invalid";
const text = "虚构的对话正文";
const privateDetail = text + " " + baseUrl + "/private?token=sample-secret";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// 请求、配置同步、回合和事件均走正式实现，只替换网络和存储。
function offline(module = "profile") {
  const send = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", send);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const turn: Turn = {
    id: randomUUID(),
    userId: randomUUID(),
    runId: randomUUID(),
    messageId: randomUUID(),
    module,
    content: { text, items: [] },
  };
  const events: string[] = [];
  const redis = {
    get: async () => turn.runId,
    del: async () => 1,
    xRange: async () => [],
    eval: async (_script: string, query: { keys: string[]; arguments: string[] }) =>
      query.keys.length === 4 ? events.push(query.arguments[0]!) : 1,
  };
  const store = {
    begin: vi.fn(async () => ({ seq: 1, context: [] })),
    finish: vi.fn(async () => undefined),
  };
  const runtime: TurnRuntime = {
    store: store as unknown as TurnRuntime["store"],
    redis: redis as unknown as TurnRuntime["redis"],
    callAgent: createLibreChat(baseUrl, "sample-secret"),
    agentOf: async () => "fixture",
  };
  const execute = async () => {
    await runTurn(runtime, turn);
    return events.join("\n");
  };
  return { send, warn, store, execute, runtime };
}

async function failed(room: ReturnType<typeof offline>, expected: string) {
  const output = await room.execute();
  expect(room.warn.mock.calls).toEqual([
    ["画像访谈本轮执行失败（LibreChat 对话，" + expected + "）"],
  ]);
  expect(room.send).toHaveBeenCalledTimes(1);
  expect(room.store.finish).toHaveBeenCalledWith(expect.objectContaining({ status: "failed" }));
  expect(output).toContain("本轮对话未完成，请重试，也可以先手动填写画像。");
  expect(output).toContain('"finish_reason":"error"');
  expect(output).not.toMatch(/虚构|sample-secret|example\.invalid|LibreChat|HTTP/u);
}

it.each([
  [401, "密钥或账号认证失败"],
  [402, "余额不足"],
  [403, "权限不足"],
  [408, "请求超时"],
  [429, "请求过于频繁"],
  [503, "上游服务异常"],
  [504, "请求超时"],
] as const)("HTTP %i 仅记录受控类别和状态", async (status, category) => {
  const room = offline();
  room.send.mockResolvedValueOnce(new Response(privateDetail, { status }));
  await failed(room, category + "，HTTP " + status);
});

it("保留代理和模型各自的状态，不转发响应正文或请求头", async () => {
  const room = offline();
  const error = { statusCode: "402", message: privateDetail, headers: { key: "sample-secret" } };
  room.send.mockResolvedValueOnce(Response.json({ error }, { status: 502 }));
  await failed(room, "余额不足，HTTP 502，上游 HTTP 402");
});

it("HTTP 成功但上游返回的是错误 JSON 时也能识别模型状态", async () => {
  const room = offline();
  room.send.mockResolvedValueOnce(
    Response.json({ error: { response: { status: 401 }, message: privateDetail } }),
  );
  await failed(room, "密钥或账号认证失败，HTTP 200，上游 HTTP 401");
});

it.each([
  [{ error: { status: 401, message: privateDetail } }, "密钥或账号认证失败，HTTP 401"],
  [{ error: { code: "invalid_api_key" } }, "密钥或账号认证失败"],
  [{ error: { code: "insufficient_balance" } }, "余额不足"],
  [{ error: { type: "insufficient_quota" } }, "可用额度不足"],
  [{ status: 504, error: privateDetail }, "请求超时，HTTP 504"],
  [{ error: { code: "429", message: privateDetail } }, "请求过于频繁，HTTP 429"],
  [{ choices: [{ finish_reason: "error", error: { status_code: 402 } }] }, "余额不足，HTTP 402"],
  [{ status: 402, choices: [{ finish_reason: "error" }] }, "余额不足，HTTP 402"],
  [{ error: { code: privateDetail, status: "401\n" + privateDetail } }, "上游响应异常"],
  [{ error: { name: privateDetail, type: privateDetail, status: 999 } }, "上游响应异常"],
  [{ error: { message: privateDetail, summary: privateDetail } }, "上游响应异常"],
] as const)("流式错误 %# 只取结构化信息，末行可缺换行", async (data, expected) => {
  const room = offline();
  room.send.mockResolvedValueOnce(new Response("data: " + JSON.stringify(data)));
  await failed(room, expected);
});

it("流式错误事件优先于之后的结束标记", async () => {
  const room = offline();
  const data = JSON.stringify({ choices: [{ error: { message: privateDetail, status: 402 } }] });
  room.send.mockResolvedValueOnce(
    new Response("event: error\r\ndata: " + data + "\r\n\r\ndata: [DONE]\n"),
  );
  await failed(room, "余额不足，HTTP 402");
});

it.each(["", "data: " + "字".repeat(3000)])(
  "明确的错误事件没有换行也会及时停止读取 %#",
  async (unfinished) => {
    vi.useFakeTimers();
    const room = offline();
    const cancel = vi.fn();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("event: error\n" + unfinished));
      },
      cancel,
    });
    room.send.mockResolvedValueOnce(new Response(body));
    const result = failed(room, "上游响应异常");
    await vi.advanceTimersByTimeAsync(unfinished ? 0 : 1000);
    await result;
    expect(cancel).toHaveBeenCalledTimes(1);
  },
);

it.each([
  [new DOMException(privateDetail, "TimeoutError"), "请求超时"],
  [new TypeError(privateDetail, { cause: { code: "UND_ERR_HEADERS_TIMEOUT" } }), "请求超时"],
  [new TypeError(privateDetail, { cause: { code: "ECONNRESET" } }), "网络中断"],
  [new TypeError(privateDetail), "网络中断"],
] as const)("连接失败 %# 不虚构 HTTP 状态码", async (cause, category) => {
  const room = offline();
  room.send.mockRejectedValueOnce(cause);
  await failed(room, category);
});

it("断流无结束标记时记为网络中断", async () => {
  const room = offline();
  room.send.mockResolvedValueOnce(new Response('data: {"choices":[]}\n'));
  await failed(room, "网络中断");
});

it("错误响应过大或取消失败时仍能结束本轮", async () => {
  const room = offline();
  const cancel = vi.fn(async () => {
    throw new Error(privateDetail);
  });
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"error":{"status":402}}'));
      controller.enqueue(new Uint8Array(8192));
    },
    cancel,
  });
  room.send.mockResolvedValueOnce(new Response(body, { status: 503 }));
  await failed(room, "上游服务异常，HTTP 503");
  expect(cancel).toHaveBeenCalledTimes(1);
});

it("错误响应体迟迟没有返回时停止读取，保留收到的状态码", async () => {
  vi.useFakeTimers();
  const room = offline();
  const cancel = vi.fn();
  const body = new ReadableStream({ cancel });
  room.send.mockResolvedValueOnce(new Response(body, { status: 401 }));
  const result = failed(room, "密钥或账号认证失败，HTTP 401");
  await vi.advanceTimersByTimeAsync(1000);
  await result;
  expect(cancel).toHaveBeenCalledTimes(1);
});

function withSync() {
  const room = offline("activity");
  const agents = createLibreChatAgents({
    baseUrl,
    email: "service@example.invalid",
    password: "sample-secret",
    store: {
      get: async () => ({ agentId: "private-agent-id", fingerprint: "stale" }),
      claim: vi.fn(),
      update: vi.fn(),
    },
  });
  room.runtime.agentOf = () =>
    agents.ensure({
      ref: "fixture",
      event_id: randomUUID(),
      purpose: "activity",
      name: "纸桥工坊",
      customized: true,
      instructions: privateDetail,
      skill: null,
      tools: [],
      enabled: true,
    });
  return room;
}

it("服务账号登录失败不记账号、凭据或对话，不尝试模型请求", async () => {
  const room = withSync();
  room.send.mockResolvedValueOnce(new Response(privateDetail, { status: 401 }));
  const output = await room.execute();
  expect(room.send).toHaveBeenCalledTimes(1);
  expect(room.store.begin).not.toHaveBeenCalled();
  expect(room.warn.mock.calls).toEqual([
    ["Agent 本轮执行失败（LibreChat 服务账号登录，密钥或账号认证失败，HTTP 401）"],
  ]);
  expect(output).toContain("本轮对话未完成，请重试");
  expect(output).not.toContain(privateDetail);
});

it("同步时登录过期只重试一次，最终失败不记 URL 或助手编号", async () => {
  const room = withSync();
  for (let attempt = 0; attempt < 2; attempt++) {
    room.send.mockResolvedValueOnce(Response.json({ token: "sample-secret" }));
    room.send.mockResolvedValueOnce(new Response(privateDetail, { status: 401 }));
  }
  await room.execute();
  expect(room.send).toHaveBeenCalledTimes(4);
  expect(room.store.begin).not.toHaveBeenCalled();
  expect(room.warn.mock.calls).toEqual([
    ["Agent 本轮执行失败（LibreChat 助手同步，密钥或账号认证失败，HTTP 401）"],
  ]);
});

it("过期后重新登录成功不误报，继续走指定的助手", async () => {
  const room = withSync();
  room.send.mockResolvedValueOnce(Response.json({ token: "expired" }));
  room.send.mockResolvedValueOnce(new Response(privateDetail, { status: 401 }));
  room.send.mockResolvedValueOnce(Response.json({ token: "sample-secret" }));
  room.send.mockResolvedValueOnce(Response.json({ id: "updated", tools: [] }));
  room.send.mockResolvedValueOnce(new Response('data: {"choices":[{"finish_reason":"stop"}]}\n'));
  await room.execute();
  expect(room.send).toHaveBeenCalledTimes(5);
  expect(room.store.begin).toHaveBeenCalledWith(expect.objectContaining({ model: "updated" }));
  expect(room.store.finish).toHaveBeenCalledWith(expect.objectContaining({ status: "completed" }));
  expect(room.warn).not.toHaveBeenCalled();
});
