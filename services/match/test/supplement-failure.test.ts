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
    const ref = /<fact id="(r\d+)"/u.exec(hit?.[2] ?? "")?.[1];
    if (!hit || !ref) throw new Error("没有找到本次评估的虚构资料");
    const fit = { criterion: "c1", level: 2, facts: [ref], quote: text };
    return { content: JSON.stringify([{ candidate: hit[1], fits: [fit] }]) };
  };
}

function run(chat: ChatFn, removePrimary = false) {
  const { data, state, sessions } = dialogue();
  const main = cardOf(direct);
  const side = cardOf(related);
  state.cards = [main, side];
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
