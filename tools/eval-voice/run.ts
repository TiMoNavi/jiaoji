/**
 * 活动助手说话评测：真模型、虚构资料、不开 Docker。
 *
 * 走线上同一段 runTurn（提示、图表计划、核对、兜底都是真的），只把 LibreChat 换成直连 DeepSeek，
 * 把业务服务换成 world.ts 里的虚构现场。所以能看出用户最后看到的字，不能证明 LibreChat 接线没问题。
 */
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { answerQuestion } from "../../services/match/src/service/questions";
import { createDeepseekClient } from "../../services/match/src/llm";
import type { MatchCard } from "../../services/match/src/types";
import type { AgentMessage } from "../../services/agent/src/librechat";
import { chartEvidence, peopleEvidence } from "../../services/agent/src/answers";
import { chartKey } from "../../services/agent/src/answers/chart-review";
import { missingPeople } from "../../services/agent/src/answers/missing";
import { forModel, toolDescription } from "../../services/agent/src/answers/tools";
import {
  appendEvent,
  eventsAfter,
  type EventBody,
  type Redis,
} from "../../services/agent/src/replay";
import { restoreChartReplies } from "../../services/agent/src/answers/chart-review";
import { createReviewer } from "../../services/agent/src/drafts/review";
import { runTurn, type Turn, type TurnRuntime } from "../../services/agent/src/turn";
import { dialogues, type Dialogue, type Turn as Step } from "./dialogues";
import { brief, byName, event, eventId, members, schedule, skillChart, viewer } from "./world";

const args = process.argv.slice(2);
const option = (name: string) => {
  const at = args.indexOf("--" + name);
  return at < 0 ? undefined : args[at + 1];
};
const key = process.env.EVAL_API_KEY || process.env.DEEPSEEK_API_KEY;
if (!key) throw new Error("没有 DeepSeek 密钥");
const out = option("out") ?? "tools/eval-voice/.runs/latest.json";
const only = option("case")?.split(",");
const budget = Number(option("budget") ?? 2);

// 按高峰价估算，真实花费不会比这个高。
const spent = { calls: 0, hit: 0, miss: 0, output: 0 };
const cost = () => (spent.hit * 0.04 + spent.miss * 2 + spent.output * 8) / 1e6;
const meter: typeof fetch = async (input, init) => {
  if (cost() > budget) throw new Error("超过本次预算，停止");
  const response = await fetch(input, init);
  const copy = response.clone();
  const body = (await copy.json().catch(() => null)) as { usage?: Record<string, number> } | null;
  const { usage = {} } = body ?? {};
  const hit = usage.prompt_cache_hit_tokens ?? 0;
  spent.calls++;
  spent.hit += hit;
  spent.miss += (usage.prompt_tokens ?? 0) - hit;
  spent.output += usage.completion_tokens ?? 0;
  return response;
};
const chat = createDeepseekClient({ apiKey: key, fetch: meter, retries: 1 });

const names = [
  ...["match.event_info", "match.find", "match.browse", "match.compare", "match.feedback"],
  ...["match.ask_about", "match.introduce", "activity.schedule", "activity.mine", "activity.teams"],
  ...["activity.organizer", "ui.show_people", "ui.compare_people", "ui.show_need"],
  ...["ui.show_shortlist", "ui.open_person", "ui.show_skills", "ui.ask_choice"],
];
const exposed = (name: string) =>
  name.replace(".", "_") + "_mcp_jiaoji-" + name.slice(0, name.indexOf("."));
const tools = names.map((name) => {
  const file = new URL(`../../packages/schema/generated/mcp/${name}.json`, import.meta.url);
  const contract = JSON.parse(readFileSync(file, "utf8"));
  const definition = toolDescription({
    namespace: contract.namespace,
    definition: {
      name: name.slice(name.indexOf(".") + 1),
      description: contract.description,
      inputSchema: contract.inputSchema,
    },
    run: async () => undefined,
  } as Parameters<typeof toolDescription>[0]);
  return {
    type: "function",
    function: {
      name: exposed(name),
      description: definition.description,
      parameters: definition.inputSchema,
    },
  };
});

const skill = readFileSync(
  new URL("../../skills/jiaoji-people-finder/SKILL.md", import.meta.url),
  "utf8",
).replace(/^---[\s\S]*?\n---\n/u, "");
const seeds = readFileSync(
  new URL("../../infra/librechat/assistant-tools.mjs", import.meta.url),
  "utf8",
);
const persona = /"交集找人",\s*"([^"]+)"/u.exec(seeds)?.[1];
if (!persona) throw new Error("找不到线上助手的说明");

function card(id: string): MatchCard {
  const facts = id === viewer.id ? viewer.facts : members.find((item) => item.id === id)!.facts;
  return {
    userId: id,
    eventId,
    facts: [...facts].map((text, index) => ({
      id: "f" + index,
      role: "evidence" as const,
      block: "projects",
      text,
    })),
  };
}

type Call = { tool: string; input: Record<string, unknown> };
class Room {
  readonly id = randomUUID();
  readonly history: AgentMessage[] = [];
  readonly events: EventBody[] = [];
  shown: string[] = [];
  run = "";
  step!: Step;
  calls: Call[] = [];
  raw = "";
  runId = randomUUID();

  redis = {
    get: async () => this.run,
    del: async () => 1,
    xRange: async (_key: string, start: string) => {
      const after = Number(start.slice(1).split("-")[0]);
      return this.events.slice(after, after + 128).map((item, index) => ({
        id: after + index + 1 + "-0",
        message: { event: JSON.stringify({ ...item, id: after + index + 1 }) },
      }));
    },
    eval: async (_script: string, query: { arguments: string[] }) => {
      const raw = query.arguments[0]!;
      if (!raw.startsWith("{")) return 1;
      this.events.push(JSON.parse(raw));
      return this.events.length;
    },
  } as unknown as Redis;

  async push(body: EventBody) {
    await appendEvent(this.redis, this.id, body, this.run);
  }

  async directive(tool: string, input: object, id: string = randomUUID()) {
    await this.push({
      type: "ui.directive",
      data: { directive_id: id, tool, args: input },
    } as EventBody);
  }

  async answer(input: Record<string, unknown>, question: string) {
    const ids = (input.ids ?? []) as string[];
    if (!ids.length || ids.some((id) => !members.some((item) => item.id === id)))
      return { error: "请先在本场找人，再查看本次对话中的成员" };
    const people = ids.map((id) => ({
      label: members.find((item) => item.id === id)!.name,
      card: card(id),
    }));
    return answerQuestion(chat, { question, people, asker: card(viewer.id) });
  }

  async find() {
    const { find, partial } = this.step;
    if (find === "clarify")
      return { status: "clarify", question: "你想和 TA 聊什么，或者一起做点什么？", people: [] };
    if (!find || find === "empty")
      return {
        status: "empty",
        people: [],
        empty_reason: "有可推荐的画像，但没有人写到这次要的经历",
        matchable_profile_count: event.discoverable_count,
      };
    const people = find.map((name) =>
      brief(byName(name), partial ? "partial" : "direct", this.step.say),
    );
    this.shown = people.map((item) => item.id);
    await this.directive("ui.show_people", { people, run_id: this.runId });
    const value = {
      status: "ok",
      run_id: this.runId,
      solved: !partial,
      summary: partial ? "这几位比较接近" : "这几位和你的需要对得上",
      matchable_profile_count: event.discoverable_count,
      people,
    };
    return forModel(value, peopleEvidence(people));
  }

  async chart(input: Record<string, unknown>) {
    const kind = input.kind as "person" | "pair" | "event";
    const person =
      (input.person_id as string) ?? this.shown[Number(input.position ?? 0) - 1] ?? undefined;
    if (kind !== "event" && !members.some((item) => item.id === person))
      return { error: "找不到本次对话里对应的卡片，请重新提问" };
    const data = skillChart(kind, person);
    await this.directive(
      "ui.show_skills",
      {
        kind,
        event_id: eventId,
        conversation_id: this.id,
        ...(kind === "event" ? {} : { person_id: person }),
      },
      chartKey(data),
    );
    return forModel({}, chartEvidence(data));
  }

  async perform(tool: string, input: Record<string, unknown>): Promise<unknown> {
    switch (tool) {
      case "match.find":
        return this.find();
      case "ui.show_skills":
        return this.chart(input);
      case "match.ask_about":
        return this.answer(input, String(input.question ?? ""));
      case "match.compare":
        return this.answer(input, "谁更适合" + String(input.focus ?? "先聊") + "？为什么");
      case "match.event_info":
        return event;
      case "activity.schedule":
        return schedule;
      case "activity.mine":
        return { checked_in: true, team: null, project: null, favorites: [] };
      case "activity.teams":
        return { teams: [], note: "还没有队伍公开招人" };
      case "activity.organizer":
        return { name: "晚风社", notice: "二楼有热水和插座，离场前把工位收拾好", people: [] };
      case "match.browse":
        return {
          total: event.discoverable_count,
          people: members.slice(0, 6).map(({ id, name, tagline }) => ({ id, name, tagline })),
        };
      case "match.introduce":
        return { status: "opened" };
      default:
        return { ok: true };
    }
  }

  async use(tool: string, input: Record<string, unknown>) {
    this.calls.push({ tool, input });
    const call_id = randomUUID();
    await this.push({
      type: "tool.started",
      data: { call_id, tool, summary: "正在处理" },
    } as EventBody);
    const value = await this.perform(tool, input).catch((error) => ({ error: String(error) }));
    const ok = !(value as { error?: string })?.error;
    await this.push({
      type: "tool.finished",
      missingPeople: missingPeople(tool, { ok, text: JSON.stringify(value) }),
      data: { call_id, tool, ok, summary: "已处理" },
    } as EventBody);
    return JSON.stringify(value);
  }
}

type Reply = {
  content: string | null;
  reasoning_content?: string;
  tool_calls?: { id: string; function: { name: string; arguments: string } }[];
};
async function request(messages: object[]): Promise<Reply> {
  for (let attempt = 0; ; attempt++) {
    const response = await meter("https://api.deepseek.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(90_000),
      body: JSON.stringify({
        model: "deepseek-flash",
        thinking: { type: "enabled" },
        max_tokens: 4000,
        messages,
        tools,
      }),
    });
    if (response.ok)
      return ((await response.json()) as { choices: { message: Reply }[] }).choices[0]!.message;
    if (attempt > 1) throw new Error("模型 HTTP " + response.status);
    await new Promise((done) => setTimeout(done, 1500));
  }
}

async function runtimeFor(room: Room): Promise<TurnRuntime> {
  const store = {
    begin: async () => ({
      seq: room.history.length + 1,
      context: room.history.filter((item) => item.content),
    }),
    finish: async ({ content }: { content: string }) => {
      room.history.push({ role: "assistant", content });
    },
  };
  async function* callAgent(_agent: string, _run: string, turn: AgentMessage[]) {
    const messages: object[] = [{ role: "system", content: persona + "\n\n" + skill }, ...turn];
    for (let round = 0; round < 7; round++) {
      const reply = await request(messages);
      if (!reply.tool_calls?.length) {
        room.raw += reply.content ?? "";
        yield { text: reply.content ?? "", finish: "stop" as const };
        return;
      }
      if (reply.content) {
        room.raw += reply.content;
        yield { text: reply.content };
      }
      messages.push({ role: "assistant", ...reply });
      for (const call of reply.tool_calls) {
        const tool = names.find((name) => exposed(name) === call.function.name);
        const input = JSON.parse(call.function.arguments || "{}");
        const content = tool ? await room.use(tool, input) : '{"error":"没有这个工具"}';
        messages.push({ role: "tool", tool_call_id: call.id, content });
      }
    }
    yield { text: "", finish: "stop" as const };
  }
  return {
    redis: room.redis,
    store,
    callAgent,
    agentOf: async () => "deepseek",
    reviewer: createReviewer({
      env: { DEEPSEEK_API_KEY: key },
      fetch: meter,
      onUsage: () => undefined,
    }),
  } as unknown as TurnRuntime;
}

async function play({ id, topic, turns }: Dialogue) {
  const room = new Room();
  const runtime = await runtimeFor(room);
  const assistant = {
    ref: "preset:people",
    event_id: eventId,
    purpose: "people",
    enabled: true,
    reviewable: true,
    customized: false,
    name: "活动助手",
    instructions: "",
    skill: null,
    tools: names,
  };
  const transcript = [];
  for (const step of turns) {
    Object.assign(room, { step, run: randomUUID(), calls: [], raw: "" });
    const before = room.events.length;
    const started = Date.now();
    const turn = {
      id: room.id,
      userId: viewer.id,
      runId: room.run,
      messageId: randomUUID(),
      content: { text: step.say, items: [] },
      module: "people",
      assistant,
      matches: {
        sessionVisible: async () => ({ visible: true }),
        skillChart: async ({ chart }: { chart: { kind: "event"; person_id?: string } }) =>
          skillChart(chart.kind, chart.person_id),
      },
      recheck: async () => assistant,
    } as unknown as Turn;
    await runTurn(runtime, turn);
    room.history.splice(room.history.length - 1, 0, { role: "user", content: step.say });
    const fresh = await eventsAfter(room.redis, room.id, before);
    await restoreChartReplies(turn, turn.assistant!, fresh);
    const shown = fresh
      .flatMap((item) => (item.type === "message.delta" ? [item.data.delta] : []))
      .join("");
    const failed = fresh.some((item) => item.type === "run.error");
    transcript.push({
      say: step.say,
      look: step.look,
      tools: room.calls.map((call) => call.tool),
      raw: room.raw,
      shown: failed ? "（本轮出错）" + shown : shown,
      changed: room.raw.trim() !== shown.trim(),
      seconds: Math.round((Date.now() - started) / 100) / 10,
    });
  }
  return { id, topic, turns: transcript };
}

const queue = dialogues.filter((item) => !only || only.includes(item.id));
const results: Awaited<ReturnType<typeof play>>[] = [];
const order = new Map(queue.map((item, index) => [item.id, index]));
await Promise.all(
  Array.from({ length: 11 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift())
      results.push(
        await play(next).catch((error) => ({ id: next!.id, topic: String(error), turns: [] })),
      );
  }),
);
results.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
writeFileSync(
  out,
  JSON.stringify({ at: new Date().toISOString(), spent, yuan: cost(), results }, null, 2),
);
const all = results.flatMap((item) => item.turns);
console.info(
  `${results.length} 段 ${all.length} 轮，被改写 ${all.filter((t) => t.changed).length} 轮，` +
    `最慢 ${Math.max(...all.map((t) => t.seconds))} 秒，${spent.calls} 次请求，按高峰价不超过 ${cost().toFixed(4)} 元`,
);
