import { expect, it, vi } from "vitest";
import { readFrame } from "../src/discovery/access";
import { createDeepseekClient } from "../src/llm";
import { measured } from "../src/measured";
import type { ChatFn } from "../src/models";
import { createMatchService } from "../src/service";
import { dialogue, owner } from "./fixtures/dialogue-service";
import { cardOf, eventId } from "./fixtures/match-context";
import { recorded } from "./fixtures/recorded";

const query = "认识做展台设计的同行";
const direct = "设计过展台的灯光布局";
const related = "策划过展览的开幕式";
function angle(id: string, label: string, description: string) {
  return { id, label, description, criteria: [{ id: "c1", text: label, importance: "must" }] };
}

function model(supplement?: ChatFn, primary?: ChatFn): ChatFn {
  return async (request) => {
    const { label, user } = request;
    if (label === "意图理解")
      return { content: JSON.stringify({ status: "ok", intent: { goal: query } }) };
    if (label === "需求推理")
      return {
        content: JSON.stringify([
          angle("main", "展台设计", "灯光布局"),
          angle("side", "展览策划", "展览开幕式"),
        ]),
      };
    if (label !== "批量评估") return { content: "{}" };
    const first = user.includes('<angle id="main"');
    const injected = first ? primary : supplement;
    if (injected) return injected(request);
    const text = first ? direct : related;
    const rows = [...user.matchAll(/<candidate id="(c\d+)">([\s\S]*?)<\/candidate>/gu)];
    const hit = rows.find((row) => row[2]?.includes(text));
    if (!hit && first) return { content: "[]" };
    const ref = /<fact id="(r\d+)"/u.exec(hit?.[2] ?? "")?.[1];
    if (!hit || !ref) throw new Error("没有找到本次评估的虚构资料");
    const fit = { criterion: "c1", level: 2, facts: [ref], quote: text };
    return { content: JSON.stringify([{ candidate: hit[1], fits: [fit] }]) };
  };
}

function run(chat: ChatFn, removePrimary = false, additional = 0) {
  const { data, state, sessions } = dialogue();
  const main = cardOf(direct);
  const side = cardOf(related);
  state.cards = [main, side, ...Array.from({ length: additional }, () => cardOf(related))];
  if (!removePrimary)
    state.profiles.set(main.userId, { id: main.userId, name: "小禾", tagline: direct });
  state.profiles.set(side.userId, { id: side.userId, name: "小书", tagline: related });
  return createMatchService({
    data,
    chat,
    sessions,
    eventContext: async () => state.event,
    resolveEvent: async () => eventId,
  }).find(owner, { query });
}

// 只注入本地替身。刻意让权限读取、用量记录与模型都抛出相同名称的超时错误。
function transport(error: Error) {
  return createDeepseekClient({
    apiKey: "fixture",
    retries: 0,
    fetch: async () => {
      throw error;
    },
  });
}

async function instrument(error: Error) {
  const { policy, s } = recorded();
  const frame = await readFrame(policy.sources, policy.clock, s.actor, s.eventId);
  const check = vi.fn(async () => {});
  const record = vi.mocked(policy.journal.recordUsage);
  const chat = measured(policy, frame, transport(error), check);
  return { check, record, chat };
}

it.each([new DOMException("等待超时", "TimeoutError"), new TypeError("网络中断")])(
  "仅补评出现模型传输异常时保留已核实的主评，%s",
  async (error) => {
    const { record, check, chat } = await instrument(error);
    const result = await run(model(chat));
    expect(check).toHaveBeenCalledOnce();
    expect(record).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ solved: true, people: [{ name: "小禾", fit: "direct" }] });
    expect(result.summary).toContain("稍后");
  },
);

it.each(["读取授权", "记录用量"])("补评阶段%s超时仍然报错", async (stage) => {
  const failure = new DOMException("操作超时", "TimeoutError");
  const { record, check, chat } = await instrument(failure);
  if (stage === "读取授权") check.mockRejectedValueOnce(failure);
  else record.mockRejectedValueOnce(failure);
  await expect(run(model(chat))).rejects.toBe(failure);
  expect(record).toHaveBeenCalledTimes(stage === "读取授权" ? 0 : 1);
});

it("主评网络失败时不提交空结果", async () => {
  const offline = transport(new TypeError("连接失败"));
  await expect(run(model(undefined, offline))).rejects.toThrow(/网络|超时/u);
});

it("主评人选在读简卡时退出，只交付补充人选时如实说明", async () => {
  const result = await run(model(), true);
  expect(result).toMatchObject({
    solved: false,
    people: [{ name: "小书", angle: "展览策划", fit: "direct" }],
  });
  expect(result.summary).toContain("比较接近");
});

it("模型已响应，客户端记录用量失败不能按传输异常处理或重试", async () => {
  const failure = new TypeError("用量暂不可写");
  const fetch = vi.fn(async () => Response.json({ choices: [{ message: { content: "[]" } }] }));
  const chat = createDeepseekClient({
    apiKey: "fixture",
    fetch,
    retries: 1,
    onUsage() {
      throw failure;
    },
  });
  await expect(run(model(chat))).rejects.toBe(failure);
  expect(fetch).toHaveBeenCalledOnce();
});

it("补评返回拒绝访问时仍然报错", async () => {
  const chat = createDeepseekClient({
    apiKey: "fixture",
    fetch: async () => new Response(null, { status: 403 }),
  });
  await expect(run(model(chat))).rejects.toThrow("模型返回 403");
});

it.each([429, 500, 503])("HTTP %i 补评只发一次，主评仍按原设置重试并上报失败", async (status) => {
  const fetch = vi.fn(async () => new Response(null, { status }));
  const chat = createDeepseekClient({ apiKey: "fixture", retries: 1, fetch });
  const result = await run(model(chat));
  expect(fetch).toHaveBeenCalledOnce();
  expect(result).toMatchObject({ solved: true, people: [{ name: "小禾" }] });
  expect(result.summary).toContain("稍后");
  await expect(run(model(undefined, chat))).rejects.toThrow("HTTP " + status);
  expect(fetch).toHaveBeenCalledTimes(3);
});

// 模拟真正接受 AbortSignal 的传输层。只有信号到来，未响应的请求才会结束。
function stalled(signal: AbortSignal) {
  return new Promise<Response>((_resolve, reject) => {
    signal.throwIfAborted();
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

it("多批补评共用 12 秒，已发请求确实中止，后续批次不再发送", async () => {
  vi.useFakeTimers();
  try {
    const signals: AbortSignal[] = [];
    const chat = createDeepseekClient({
      apiKey: "fixture",
      fetch: async (_url, options) => {
        const signal = options!.signal!;
        signals.push(signal);
        if (signals.length > 4) return stalled(signal);
        await new Promise((resolve) => setTimeout(resolve, 7000));
        return Response.json({ choices: [{ message: { content: "[]" } }] });
      },
    });
    const result = run(model(chat), false, 71);
    await vi.advanceTimersByTimeAsync(6999);
    expect(signals).toHaveLength(4);
    await vi.advanceTimersByTimeAsync(5000);
    expect(signals).toHaveLength(8);
    expect(signals.slice(4).every((s) => !s.aborted)).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(signals.slice(4).every((s) => s.aborted)).toBe(true);
    await expect(result).resolves.toMatchObject({ solved: true, people: [{ name: "小禾" }] });
    expect(signals).toHaveLength(8);
  } finally {
    vi.useRealTimers();
  }
});

it("补评也遵守原来更短的单次请求超时，而且不重试", async () => {
  const fetch = vi.fn(async (_url: unknown, options?: RequestInit) => stalled(options!.signal!));
  const chat = createDeepseekClient({ apiKey: "fixture", timeoutMs: 15, fetch });
  await expect(run(model(chat))).resolves.toMatchObject({
    solved: true,
    people: [{ name: "小禾" }],
  });
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0]![1]?.signal?.aborted).toBe(true);
});

it("补评核对授权期间时间用完，既不发出模型请求也不记未发生的用量", async () => {
  const { policy, s } = recorded();
  const frame = await readFrame(policy.sources, policy.clock, s.actor, s.eventId);
  const send = vi.fn(async () => ({ content: "[]" }));
  const confirm = vi.fn(() => new Promise<void>((resolve) => setTimeout(resolve, 13_000)));
  const chat = measured(policy, frame, send, confirm);
  vi.useFakeTimers();
  try {
    const result = run(model(chat));
    await vi.advanceTimersByTimeAsync(13_000);
    await expect(result).resolves.toMatchObject({ solved: true, people: [{ name: "小禾" }] });
    expect(confirm).toHaveBeenCalledOnce();
    expect(send).not.toHaveBeenCalled();
    expect(policy.journal.recordUsage).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("补评有其他批次报权限错误时，同时中止仍未返回的可选请求", async () => {
  const denied = new Error("资料授权已撤回");
  const signals: AbortSignal[] = [];
  const chat = createDeepseekClient({
    apiKey: "fixture",
    fetch: async (_url, options) => {
      const signal = options!.signal!;
      signals.push(signal);
      return stalled(signal);
    },
  });
  let count = 0;
  const supplement: ChatFn = async (request) => {
    if (++count === 2) throw denied;
    return chat(request);
  };
  await expect(run(model(supplement), false, 15)).rejects.toBe(denied);
  expect(signals).toHaveLength(1);
  expect(signals[0]?.aborted).toBe(true);
});

it("首轮并发补评遭到限流后不再发出排队的下一批", async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 429 }));
  const chat = createDeepseekClient({ apiKey: "fixture", fetch });
  await expect(run(model(chat), false, 39)).resolves.toMatchObject({
    solved: true,
    people: [{ name: "小禾" }],
  });
  expect(fetch).toHaveBeenCalledTimes(4);
});
