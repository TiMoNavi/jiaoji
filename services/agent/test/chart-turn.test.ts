import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import type { ResolvedAssistant, SkillChartRef, SseEvent } from "@jiaoji/schema";
import type { AgentMessage } from "../src/librechat";
import type { TurnDelegation } from "../src/gateway";
import { appendEvent, type Redis, type EventBody } from "../src/replay";
import { runTurn, type Turn, type TurnRuntime } from "../src/turn";
import { requestedChart } from "../src/chart-turn";

const first = { id: randomUUID(), name: "木桥" };
const other = { id: randomUUID(), name: "绿弦" };
const question = "想看看全场参与者的技能分布图";
const claimed = "全场能力分布图已放进对话，可以点开查看原话和出处。";

function journal() {
  let run = randomUUID();
  const events: SseEvent[] = [];
  const grants: TurnDelegation[] = [];
  const redis = {
    get: async () => run,
    del: async () => 1,
    xRange: vi.fn(async (_key: string, start: string) => {
      const after = Number(start.slice(1).split("-")[0]);
      return events.slice(after, after + 128).map((event) => ({
        id: event.id + "-0",
        message: { event: JSON.stringify(event) },
      }));
    }),
    eval: async (_script: string, query: { arguments: string[] }) => {
      const raw = query.arguments[0]!;
      if (query.arguments[1]?.startsWith("{")) grants.push(JSON.parse(query.arguments[1]));
      if (!raw.startsWith("{")) return 1;
      const id = events.length + 1;
      events.push({ ...JSON.parse(raw), id });
      return id;
    },
  } as unknown as Redis;
  return { events, redis, grants, next: () => (run = randomUUID()) };
}

type ResponsePlan = {
  answer: string;
  before?: () => Promise<void>;
  purpose?: "people" | "activity";
  disabled?: boolean;
  withdraw?: boolean;
};

function assistant(redis: Redis) {
  const history: AgentMessage[] = [];
  const store = {
    begin: async () => ({ seq: history.length + 1, context: [...history] }),
    finish: vi.fn(async ({ content }: { content: string }) => {
      history.push({ role: "assistant", content });
    }),
  };
  let reply: ResponsePlan;
  const send = vi.fn(async function* (_agent: string, _run: string, _messages: AgentMessage[]) {
    yield { text: reply.answer.slice(0, 5) };
    await reply.before?.();
    yield { text: reply.answer.slice(5), finish: "stop" as const };
  });
  const runtime = {
    store,
    redis,
    agentOf: async () => "offline",
    callAgent: send,
  } as unknown as TurnRuntime;
  return {
    send,
    runtime,
    store,
    history,
    setReply: (value: ResponsePlan) => {
      reply = value;
    },
  };
}

function workshop() {
  const { events, redis, grants, next } = journal();
  const event_id = randomUUID(),
    id = randomUUID(),
    userId = randomUUID();
  const { send, runtime, store, history, setReply } = assistant(redis);
  let runId = "";
  const append = async (event: EventBody) => {
    await appendEvent(redis, id, event, runId);
  };
  const submit = async (text: string, response: ResponsePlan) => {
    setReply(response);
    runId = next();
    const request = turn({ event_id, id, runId, userId }, text, response);
    const start = events.length;
    const call = send.mock.calls.length;
    await runTurn(runtime, request);
    const messages = send.mock.calls[call]?.[2] ?? [];
    if (messages.length) expect(messages.at(-1)).toEqual({ role: "user", content: text });
    history.splice(history.length - 1, 0, { role: "user", content: text });
    const deltas = events
      .slice(start)
      .flatMap((event) => (event.type === "message.delta" ? [event.data.delta] : []));
    const answer = deltas.join("");
    expect(store.finish).toHaveBeenLastCalledWith(
      expect.objectContaining({ content: answer, status: "completed" }),
    );
    return { answer, messages, recheck: request.recheck, deltas };
  };
  return { event_id, id, send, submit, append, grants };
}

function turn(
  scope: { id: string; event_id: string; runId: string; userId: string },
  text: string,
  options: ResponsePlan,
): Turn {
  const { event_id, ...ids } = scope;
  const purpose = options.purpose ?? "people";
  const people = options.disabled ? ["match.find"] : ["match.find", "ui.show_skills"];
  const assistant: ResolvedAssistant = {
    ref: "preset:people",
    event_id,
    purpose,
    enabled: true,
    reviewable: true,
    customized: false,
    name: "活动助手",
    instructions: "测试",
    skill: null,
    tools: purpose === "people" ? people : ["activity.schedule"],
  };
  return {
    ...ids,
    messageId: randomUUID(),
    content: { text, items: [] },
    module: purpose,
    assistant,
    recheck: vi.fn(async (events?: SseEvent[]) =>
      options.withdraw &&
      events?.some((event) => event.type === "ui.directive" && event.data.tool === "ui.show_skills")
        ? { ...assistant, tools: ["match.find"] }
        : assistant,
    ),
  };
}

type Room = ReturnType<typeof workshop>;
function card(room: Room, people = [first, other]) {
  return () =>
    room.append({
      type: "ui.directive",
      data: {
        directive_id: randomUUID(),
        tool: "ui.show_people",
        args: { people },
      },
    });
}

function chart(room: Room, kind: SkillChartRef["kind"], override: Partial<SkillChartRef> = {}) {
  const args = {
    kind,
    event_id: room.event_id,
    conversation_id: room.id,
    ...(kind === "event" ? {} : { person_id: first.id }),
    ...override,
  };
  return () =>
    room.append({
      type: "ui.directive",
      data: { directive_id: randomUUID(), tool: "ui.show_skills", args },
    });
}

it("每次新提问都提供新的调用指令，上一轮的回复和同一类型的旧图都不算交付", async () => {
  const room = workshop();
  await room.submit("下个环节几点？", { answer: "下午三点。" });
  await room.submit("想找懂录音的人", { answer: "看看这两位。", before: card(room) });
  for (const [kind, text, answer] of [
    ["person", "请展示第一位的个人能力图", "个人能力图已经展示。"],
    ["pair", "把我跟木桥放到一张图里比较", "对照图已展示。"],
    ["event", question, claimed],
  ] as const) {
    const result = await room.submit(text, { answer, before: chart(room, kind) });
    const hint = result.messages.at(-2)!;
    expect(hint.role).toBe("system");
    expect(hint.content).toMatch(/本轮重新调用 ui_show_skills/);
    expect(hint.content).toContain(kind);
    if (kind !== "event") expect(hint.content).toContain("position=1");
    expect(room.grants.at(-1)?.expectedChart).toEqual(
      kind === "event" ? { kind } : { kind, person_id: first.id },
    );
    expect(result.answer).toBe(answer);
    expect(result.recheck).toHaveBeenLastCalledWith([
      expect.objectContaining({
        type: "ui.directive",
        data: expect.objectContaining({ tool: "ui.show_skills" }),
      }),
    ]);
  }
  const failed = await room.submit("再来一张全员能力图", { answer: claimed });
  expect(failed.messages.some((entry) => entry.content === claimed)).toBe(true);
  expect(failed.answer).toContain("重新提问");
  expect(failed.deltas).toHaveLength(1);
  expect(failed.answer).not.toContain("放进对话");
  expect(room.send).toHaveBeenCalledTimes(6);
});

it.each(["说得详细一点，展示全场的能力图", "大家都会什么？给我一张图表"])(
  "非图表事件、工具开始或结束均不能证明本轮出图，细说时不提前泄漏成功提示 %s",
  async (text) => {
    const room = workshop();
    const call_id = randomUUID();
    const before = async () => {
      await room.append({
        type: "tool.started",
        data: { call_id, tool: "ui.show_skills", summary: "已开始" },
      });
      await room.append({
        type: "tool.finished",
        data: { call_id, tool: "ui.show_skills", ok: false, summary: "未完成" },
      });
    };
    const result = await room.submit(text, { answer: claimed, before });
    expect(result.answer).toContain("没有成功");
    expect(result.answer).not.toContain("查看原话");
    expect(result.deltas).toHaveLength(1);
    expect(room.send).toHaveBeenCalledTimes(1);
  },
);

it("只核对本活动、本会话、本次请求的视图和人选", async () => {
  const room = workshop();
  await room.submit("帮我找人", { answer: "看看这两位。", before: card(room) });
  for (const before of [
    chart(room, "person"),
    chart(room, "event", { event_id: randomUUID() }),
    chart(room, "event", { conversation_id: randomUUID() }),
  ]) {
    const result = await room.submit(question, { answer: claimed, before });
    expect(result.answer).toContain("重新提问");
  }
  const wrong = await room.submit("看第一位的能力图", {
    answer: "个人能力图已生成。",
    before: chart(room, "person", { person_id: other.id }),
  });
  expect(wrong.answer).toContain("重新提问");
});

it("上轮对照图不能充当本轮全场图，换图不多请求一次模型", async () => {
  const room = workshop();
  await room.submit("找懂木工的朋友", { answer: "看看这两位。", before: card(room) });
  const pair = await room.submit("把我和第一位放在一张图里对照一下", {
    answer: "你和他的能力图已展示。",
    before: chart(room, "pair"),
  });
  expect(pair.answer).toBe("你和他的能力图已展示。");
  const result = await room.submit("全场的人都会什么？给我看看图表", { answer: claimed });
  expect(result.messages.at(-2)?.content).toContain('{"kind":"event"}');
  expect(result.answer).toContain("重新提问");
  expect(room.send).toHaveBeenCalledTimes(3);
});

it("工具下发图表后权限收回，不能告诉用户图表可用", async () => {
  const room = workshop();
  const result = await room.submit(question, {
    answer: claimed,
    before: chart(room, "event"),
    withdraw: true,
  });
  expect(result.answer).toContain("暂时不能查看");
  expect(result.answer).not.toContain("放进对话");
});

it("按名字选人，用户解读原图时不要求重画", async () => {
  const room = workshop();
  await room.submit("推荐两位会摄影的人", { answer: "看看这两位。", before: card(room) });
  const result = await room.submit("给木桥画一张技能图", {
    before: chart(room, "person"),
    answer: "已展示个人能力图。",
  });
  expect(result.messages.at(-2)?.content).toContain("kind=person，position=1");
  const answer = "实心格表示有亲手做过的记录。";
  const explanation = await room.submit("上一张图表如何解读？", { answer });
  expect(explanation.answer).toBe(answer);
  expect(explanation.messages.at(-2)?.role).toBe("assistant");
});

it("技能分布按明确人选出图，仅明确全场时才锁定全场类型", async () => {
  const room = workshop();
  await room.submit("找做摄影的朋友", { answer: "看看这两位。", before: card(room) });
  const text = "给我看木桥的技能分布图";
  const answer = "木桥的能力分布图已展示。";
  const result = await room.submit(text, { before: chart(room, "person"), answer });
  expect(result.answer).toBe(answer);
  expect(result.messages.at(-2)?.content).toContain("kind=person，position=1");
  expect(room.grants.at(-1)?.expectedChart).toEqual({ kind: "person", person_id: first.id });
  const mismatch = await room.submit(text, { before: chart(room, "person"), answer: claimed });
  expect(mismatch.answer).toContain("重新提问");
  const event = await room.submit("看过木桥了，再看全场技能分布", {
    before: chart(room, "event"),
    answer: claimed,
  });
  expect(event.answer).toBe(claimed);
  expect(room.grants.at(-1)?.expectedChart).toEqual({ kind: "event" });
  expect(requestedChart("看一下技能分布")).toBe("unspecified");
});

it("没有开放权限就不能确认出图，真实的拒绝、澄清和对原图的提问照常保留", async () => {
  const room = workshop();
  for (const policy of [{ purpose: "activity" as const }, { disabled: true }]) {
    const result = await room.submit(question, { answer: claimed, ...policy });
    expect(result.answer).toContain("发布画像");
    expect(result.messages.at(-2)?.content).toContain("没有人物图表权限");
    const answer = "本场暂未开放能力图表。";
    expect((await room.submit(question, { answer, ...policy })).answer).toBe(answer);
  }
  for (const answer of [
    "你想查看哪一位的能力图？",
    "我已展示两位候选，你想看哪一位的能力图？",
    "请问需要我为你生成哪位的图表？",
    "暂时无法为你生成图表，请稍后重试。",
  ])
    expect((await room.submit("给我看看个人能力图", { answer })).answer).toBe(answer);
  expect(requestedChart("上一张图里的实心格代表什么意思？")).toBeUndefined();
  expect(requestedChart("想认识会画图的人")).toBeUndefined();
  expect(requestedChart("看看他是否擅长数据分析")).toBeUndefined();
  expect(requestedChart("帮我找擅长做数据图表的人")).toBeUndefined();
  expect(requestedChart("不要画图，用文字回答")).toBeUndefined();
});

it.each([
  ["给我推荐擅长做数据图表的人", "我已展示两位擅长做数据图表的朋友。"],
  ["给我找做图表设计的同行", "这两位图表设计师都做过可视化。"],
  ["请给我看看日程图表，路演几点？", "路演在下午两点开始。"],
])("找人、职业和日程里的图表不触发能力图核验，保留原问题和回答 %s", async (text, answer) => {
  const room = workshop();
  const result = await room.submit(text, { answer });
  expect(result.answer).toBe(answer);
  expect(requestedChart(text)).toBeUndefined();
  expect(room.grants.at(-1)?.expectedChart).toBeUndefined();
  expect(result.messages.at(-2)?.content).not.toContain("本轮尚未出图");
});

it("越界序号或同名人选在工具委派前先问清楚，给出序号后可正常出图", async () => {
  const room = workshop();
  const namesakes = [first, { ...other, name: first.name }];
  await room.submit("找两位朋友", { answer: "看看这两位。", before: card(room, namesakes) });
  for (const text of [
    "看第三位的能力图",
    "和第12位对比画张图",
    "看看第七位的技能分布图",
    "展示木桥的技能图",
    "给我看木桥的技能分布图",
  ]) {
    const result = await room.submit(text, {
      answer: "第一位的能力图已展示。",
      before: chart(room, "person"),
    });
    expect(result.answer).toContain("第几位");
    expect(result.messages).toHaveLength(0);
  }
  expect(room.send).toHaveBeenCalledTimes(1);
  expect(room.grants).toHaveLength(1);
  const result = await room.submit("看看第二位木桥的个人能力图", {
    answer: "已展示第二位的能力图。",
    before: chart(room, "person", { person_id: other.id }),
  });
  expect(result.answer).toContain("已展示");
  expect(room.grants.at(-1)?.expectedChart).toEqual({ kind: "person", person_id: other.id });
});

it("出图声明后附带问题仍要核对指令与权限", async () => {
  const room = workshop();
  const answer = "这是你要的全场能力图，点开可看原话，还需要继续吗？";
  expect((await room.submit(question, { answer })).answer).toContain("重新提问");
  const restricted = await room.submit(question, { answer, purpose: "activity" });
  expect(restricted.answer).toContain("暂时不能查看");
});

it("单字同名和全角序号也按最近一批简卡确认", async () => {
  const room = workshop();
  const namesakes = [first, other].map((person) => ({ ...person, name: "舟" }));
  await room.submit("找懂徒步的人", { answer: "看看这两位。", before: card(room, namesakes) });
  for (const text of ["看看舟的能力图", "给我看第３位的图"]) {
    const result = await room.submit(text, { answer: "已生成能力图。" });
    expect(result.answer).toContain("第几位");
  }
  expect(room.send).toHaveBeenCalledTimes(1);
});
