import { randomUUID } from "node:crypto";
import { toMcpToolName, type ASSISTANT_INTERNAL, type InternalApi } from "@jiaoji/schema";
import type { AgentTool } from "@jiaoji/server";
import { expect, it, vi } from "vitest";
import { createGateway, delegate, type AssistantApi, type TurnDelegation } from "../src/gateway";
import type { Redis } from "../src/replay";
import type { createAgentStore } from "../src/store";

const paper = { id: randomUUID(), name: "纸桥组虚构成员" };
const model = { id: randomUUID(), name: "模型组虚构成员" };
const text = "这里是虚构交流经历";
const userId = randomUUID(),
  eventId = randomUUID(),
  conversationId = randomUUID();

function fixture() {
  let delegation: string | null = null;
  const history = { expected_ids: [] as string[], require_history: false };
  const sequence: string[] = [];
  const cache: string[] = [];
  const redis = {
    xRange: async (_key: string, start: string) =>
      cache
        .map((event, index) => ({ id: `${index + 1}-0`, message: { event } }))
        .slice(Number(start.slice(1).split("-")[0])),
    get: async () => delegation,
    set: async (_key: string, value: string) => {
      delegation = value;
    },
    eval: async (_script: string, input: { arguments: string[] }) => {
      const data = input.arguments[0]!;
      if (data.includes("ui.directive")) sequence.push("card");
      return cache.push(data);
    },
  } as unknown as Redis;
  const rememberPeople = vi.fn(
    async (_id: string, _owner: string, _event: string, ids: string[]) => {
      sequence.push("save");
      history.expected_ids = [...new Set([...history.expected_ids, ...ids])];
      history.require_history = true;
    },
  );
  const store = {
    audit: vi.fn(),
    peopleHistory: async () => history,
    rememberPeople,
  } as unknown as ReturnType<typeof createAgentStore>;
  const matches = {
    sessionVisible: vi.fn(async () => {
      sequence.push("check");
      return { visible: true };
    }),
  };
  return { redis, matches, store, rememberPeople, cache, sequence, history };
}

function response(value: unknown, directives: unknown[] = []) {
  return {
    denied: null,
    output: { value, placeholders: directives.map(() => randomUUID()) },
    directives,
  };
}

function invoke(
  gateway: ReturnType<typeof createGateway>,
  runId: string,
  key: string,
  tool: string,
) {
  return async (input: unknown = {}) => {
    const result = await gateway.request("/" + tool.split(".")[0], {
      method: "POST",
      headers: {
        authorization: "Bearer " + key,
        "x-run-id": runId,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: toMcpToolName(tool), arguments: input },
      }),
    });
    return ((await result.json()) as { result: { isError: boolean; content: { text: string }[] } })
      .result;
  };
}

async function channel(
  tool: string,
  disconnected = false,
  expectedChart?: TurnDelegation["expectedChart"],
) {
  const context = fixture();
  const { redis, store, matches } = context;
  const runId = randomUUID(),
    key = randomUUID();
  await delegate(redis, runId, {
    userId,
    conversationId,
    turn: 1,
    expectedChart,
    assistant: { event_id: eventId, ref: "preset:people", purpose: "people" },
  });
  const call = vi.fn<InternalApi<typeof ASSISTANT_INTERNAL>["call"]>(async () =>
    response({ answer: text }),
  );
  const api: AssistantApi = { resolve: vi.fn(), call };
  const tools: AgentTool[] = [
    {
      namespace: tool.split(".")[0]!,
      definition: { name: toMcpToolName(tool), inputSchema: { type: "object" } },
      run: vi.fn(),
    },
  ];
  const gateway = createGateway(redis, store, key, tools, api, disconnected ? undefined : matches);
  return { ...context, call, ask: invoke(gateway, runId, key, tool) };
}

it("先记候选本人编号并复查，才向模型和缓存交付。标题、卡片和推荐批次编号不入记录", async () => {
  const { ask, call, matches, rememberPeople, cache, sequence } = await channel("match.find");
  const people = [paper];
  const run_id = randomUUID();
  const card = { tool: "ui.show_people", args: { run_id, people, title: "纸桥工坊" } };
  call.mockResolvedValue(response({ people, summary: text }, [card]));
  const answer = await ask({ query: "纸桥演示" });
  expect(answer.isError).toBe(false);
  expect(rememberPeople).toHaveBeenCalledWith(conversationId, userId, eventId, [paper.id]);
  expect(sequence).toEqual(["check", "save", "check", "card"]);
  expect(matches.sessionVisible).toHaveBeenLastCalledWith({
    session_id: conversationId,
    user_id: userId,
    event_id: eventId,
    expected_ids: [paper.id],
    require_history: true,
  });
  expect(cache.join("")).toContain(paper.name);
  expect(answer.content[0]?.text).toContain(text);
});

it("浏览只有模型文字也要记录，复看时不能因为没发人物卡而丢掉候选", async () => {
  const { ask, call, rememberPeople, sequence } = await channel("match.browse");
  call.mockResolvedValue(response({ people: [paper, model], total: 2 }));
  expect((await ask()).isError).toBe(false);
  expect(rememberPeople).toHaveBeenCalledWith(conversationId, userId, eventId, [
    paper.id,
    model.id,
  ]);
  expect(sequence).toEqual(["check", "save", "check"]);
});

it.each(["match.get_person", "match.introduce", "ui.open_person", "activity.person"])(
  "未出现过的人不能用 %s 直接查询",
  async (tool) => {
    const { ask, call, history } = await channel(tool);
    history.expected_ids.push(paper.id);
    history.require_history = true;
    expect((await ask({ id: model.id })).isError).toBe(true);
    expect(call).not.toHaveBeenCalled();
  },
);

it.each([
  "match.ask_about",
  "match.compare",
  "ui.show_people",
  "ui.compare_people",
  "match.feedback",
])("%s 多个目标中有一人未出现也不允许", async (tool) => {
  const { ask, call, history } = await channel(tool);
  history.expected_ids.push(paper.id);
  history.require_history = true;
  expect((await ask({ ids: [paper.id, model.id] })).isError).toBe(true);
  expect(call).not.toHaveBeenCalled();
});

it("之前交付且当前仍可见的目标可以查活动轨迹", async () => {
  const { ask, call, history } = await channel("activity.person");
  history.expected_ids.push(paper.id);
  history.require_history = true;
  const result = await ask({ id: paper.id });
  expect(result.isError).toBe(false);
  expect(result.content[0]?.text).toContain(text);
  expect(call).toHaveBeenCalledTimes(1);
});

it.each(["withdrawn", "storage", "unknown", "lost"])(
  "工具返回时发生异常（%s）不向模型或事件流透露内容",
  async (reason) => {
    const { ask, call, matches, cache, rememberPeople } = await channel("match.find");
    const people = [paper];
    call.mockResolvedValue(
      response({ people, summary: text }, [{ tool: "ui.show_people", args: { people } }]),
    );
    if (reason === "withdrawn")
      matches.sessionVisible
        .mockResolvedValueOnce({ visible: true })
        .mockResolvedValue({ visible: false });
    if (reason === "storage") rememberPeople.mockRejectedValue(new Error(text));
    if (reason === "lost") rememberPeople.mockResolvedValue(undefined);
    if (reason === "unknown")
      call.mockResolvedValue(response({ people: [{ id: "旧编号", name: paper.name }] }));
    const result = await ask({ query: "工坊" });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result) + cache.join("")).not.toContain(text);
    expect(JSON.stringify(result) + cache.join("")).not.toContain(paper.name);
  },
);

it("候选夹和草稿只可重开已经交付过的成员，漏核草稿编号也会拒绝", async () => {
  const { ask, history, call, cache } = await channel("ui.show_shortlist");
  history.expected_ids.push(paper.id);
  history.require_history = true;
  const drafts = [{ person_id: model.id, draft_id: randomUUID(), note: text }];
  call.mockResolvedValue(
    response({ delivered: true }, [
      { tool: "ui.show_shortlist", args: { people: [paper], drafts } },
    ]),
  );
  expect((await ask()).isError).toBe(true);
  expect(cache.join("")).not.toContain(text);
});

it("人员复验依赖缺失时不执行找人工具", async () => {
  const { ask, call } = await channel("match.find", true);
  expect((await ask({ query: "纸桥" })).isError).toBe(true);
  expect(call).not.toHaveBeenCalled();
});

it("全场图只送出引用，不要求先推荐、写入推荐历史或带出名单", async () => {
  const { ask, call, history, rememberPeople, cache } = await channel("ui.show_skills");
  const args = { kind: "event", event_id: eventId, conversation_id: conversationId };
  call.mockResolvedValue(response({ delivered: true }, [{ tool: "ui.show_skills", args }]));
  expect((await ask({ kind: "event" })).isError).toBe(false);
  expect(rememberPeople).not.toHaveBeenCalled();
  expect(history).toEqual({ expected_ids: [], require_history: false });
  expect(cache.join("")).toContain("ui.show_skills");
  expect(cache.join("")).not.toContain(paper.id);
  expect((await ask({ kind: "person", person_id: paper.id })).isError).toBe(true);
  expect(call).toHaveBeenCalledTimes(1);
});

it("图表委派在调用助手前锁定已选的人和类型，不能换成其他有权查看的人", async () => {
  const expected = { kind: "pair" as const, person_id: model.id };
  const { ask, call, cache, history } = await channel("ui.show_skills", false, expected);
  history.require_history = true;
  history.expected_ids = [paper.id, model.id];
  const data = {
    directive_id: randomUUID(),
    tool: "ui.show_people",
    args: { people: [paper, model] },
  };
  cache.push(JSON.stringify({ type: "ui.directive", data }));
  const args = { ...expected, event_id: eventId, conversation_id: conversationId };
  call.mockResolvedValue(response({ delivered: true }, [{ tool: "ui.show_skills", args }]));
  for (const wrong of [
    { kind: "event" },
    { kind: "pair", position: 1 },
    { kind: "pair", person_id: paper.id },
    { kind: "person", position: 2 },
  ])
    expect((await ask(wrong)).isError).toBe(true);
  expect(call).not.toHaveBeenCalled();
  expect(cache.join("")).not.toContain('"tool":"ui.show_skills","args"');
  expect((await ask({ kind: "pair", position: 2 })).isError).toBe(false);
  expect(call).toHaveBeenCalledTimes(1);
  expect(call.mock.calls[0]?.[0].owner).not.toHaveProperty("expectedChart");
});

it("按最后已交付一批的顺序定位，越界或工具私自换人被拦下", async () => {
  const { ask, call, cache, history } = await channel("ui.show_skills");
  history.require_history = true;
  history.expected_ids = [paper.id, model.id];
  expect((await ask({ kind: "person", person_id: model.id })).isError).toBe(true);
  expect(call).not.toHaveBeenCalled();
  for (const people of [[paper, model], [model]]) {
    const data = { directive_id: randomUUID(), tool: "ui.show_people", args: { people } };
    cache.push(JSON.stringify({ type: "ui.directive", data }));
  }
  const args = {
    kind: "pair",
    person_id: model.id,
    event_id: eventId,
    conversation_id: conversationId,
  };
  call.mockResolvedValue(response({ delivered: true }, [{ tool: "ui.show_skills", args }]));
  expect((await ask({ kind: "pair", position: 2 })).isError).toBe(true);
  expect(call).not.toHaveBeenCalled();
  expect((await ask({ kind: "pair", position: 1 })).isError).toBe(false);
  expect(call).toHaveBeenCalledWith(
    expect.objectContaining({ input: { kind: "pair", person_id: model.id } }),
  );
  expect((await ask({ kind: "pair", person_id: paper.id })).isError).toBe(true);
  expect((await ask({ kind: "pair", position: 1, count: 5 })).isError).toBe(true);
});

it("没有找到人也保留时段复核要求，业务报错不冒充一次已交付的查询", async () => {
  const { ask, call, rememberPeople, matches } = await channel("match.find");
  call.mockResolvedValueOnce(response({ error: "无法查询" }));
  expect((await ask()).isError).toBe(false);
  expect(rememberPeople).not.toHaveBeenCalled();
  call.mockResolvedValueOnce(response({ status: "empty", people: [] }));
  expect((await ask()).isError).toBe(false);
  expect(rememberPeople).toHaveBeenCalledWith(conversationId, userId, eventId, []);
  expect(matches.sessionVisible).toHaveBeenLastCalledWith(
    expect.objectContaining({
      expected_ids: [],
      require_history: true,
    }),
  );
});
