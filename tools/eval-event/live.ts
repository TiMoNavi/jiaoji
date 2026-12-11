/**
 * 办活动对话的真实模型联调（任务 31）。
 *
 *   EVENT_EVAL_API_KEY=… pnpm exec tsx tools/eval-event/live.ts [--case casual] [--runs 3]
 *   pnpm exec tsx tools/eval-event/live.ts --stub     # 不用密钥，用脚本假装模型，检查这个脚本本身
 *
 * 两个模型各自独立：模拟主办方（sim-organizer Skill + 案例的 persona）和策划助手（jiaoji-event-planner Skill）。
 * 助手调用的是真实的 event.* 工具和内存数据库；最后用 checks.ts 检查草稿。
 *
 * 环境变量：EVENT_EVAL_API_KEY（或 DEEPSEEK_API_KEY）、EVENT_EVAL_BASE_URL（默认 DeepSeek）、
 * EVENT_EVAL_PLANNER_MODEL、EVENT_EVAL_SIM_MODEL。评分用的是规则检查，没有用模型裁判：
 * 检查的都是能对着“主办方真正给出的事实”核对的东西。
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import type { Db } from "../../packages/db/src/index";
import { createTestDb } from "../../packages/db/src/testing";
import { cases } from "./cases";
import type { EvalCase } from "./cases";
import { checkDraft } from "./checks";
import { eventTools, startEventChat } from "./harness";

const root = new URL("../../", import.meta.url);
const args = process.argv.slice(2);
const flag = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : (args[at + 1] ?? "");
};
const stub = args.includes("--stub");
const only = flag("case");
const runs = Number(flag("runs") ?? 1);
const MAX_ORGANIZER_MESSAGES = 6;
const MAX_TOOL_ROUNDS = 8;

type ToolCall = { id: string; function: { name: string; arguments: string } };
type Message = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
};
type ToolDef = { name: string; description: string; inputSchema: unknown };

async function skill(path: string) {
  const text = await readFile(new URL(path, root), "utf8");
  return text.replace(/^---[\s\S]*?---\s*/, "").trim();
}

async function complete(
  api: { base: string; key: string },
  model: string,
  messages: Message[],
  tools?: ToolDef[],
) {
  const response = await fetch(`${api.base}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${api.key}` },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.4,
      ...(tools
        ? {
            tools: tools.map((tool) => ({
              type: "function",
              function: {
                name: tool.name,
                description: tool.description,
                parameters: tool.inputSchema,
              },
            })),
          }
        : {}),
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`模型调用失败：${response.status} ${await response.text()}`);
  const data = (await response.json()) as { choices: { message: Message }[] };
  return data.choices[0]!.message;
}

const askTool: ToolDef = {
  name: "ui_ask_choice",
  description:
    "在对话里发选项卡，问主办方 1–3 个问题，每个问题 2–4 个你猜的具体选项，推荐的放第一个。主办方点选后的内容会作为他的下一条消息回来。",
  inputSchema: {
    type: "object",
    properties: {
      questions: {
        type: "array",
        minItems: 1,
        maxItems: 3,
        items: {
          type: "object",
          properties: {
            question: { type: "string" },
            options: {
              type: "array",
              items: {
                type: "object",
                properties: { label: { type: "string" } },
                required: ["label"],
              },
            },
          },
          required: ["question", "options"],
        },
      },
    },
    required: ["questions"],
  },
};

/** 选项卡在评测里变成文字，给模拟主办方看 */
function renderCard(input: unknown) {
  const questions =
    (input as { questions?: { question?: string; options?: { label?: string }[] }[] }).questions ??
    [];
  return questions
    .map(
      (item) =>
        `【选项卡】${item.question ?? ""}（${(item.options ?? []).map((o) => o.label).join(" / ")}，也可以自己说）`,
    )
    .join("\n");
}

async function converse(db: Db, test: EvalCase, api: { base: string; key: string }) {
  const plannerModel = stub
    ? "stub-planner"
    : (process.env.EVENT_EVAL_PLANNER_MODEL ?? "deepseek-chat");
  const simModel = stub ? "stub-sim" : (process.env.EVENT_EVAL_SIM_MODEL ?? plannerModel);
  const marker = `<!-- eval-case:${test.id} -->`;
  const planner: Message[] = [
    {
      role: "system",
      content: `${marker}\n${await skill("skills/jiaoji-event-planner/SKILL.md")}\n\n## 环境\n工具名里的点在这里写作下划线（event.propose 写作 event_propose，ui.ask_choice 写作 ui_ask_choice）。`,
    },
  ];
  const sim: Message[] = [
    {
      role: "system",
      content: `${marker}\n${await skill("skills/sim-organizer/SKILL.md")}\n\n## 你的角色设定\n${test.persona}`,
    },
  ];

  const chat = await startEventChat(db);
  const tools = eventTools(db);
  const defs: ToolDef[] = [...tools.tools.map((t) => t.definition as ToolDef), askTool];
  const log: string[] = [];
  let rejections = 0;
  let organizer = test.turns[0]!.organizer;
  let organizerMessages = 0;
  let asked = false;

  while (organizerMessages < MAX_ORGANIZER_MESSAGES) {
    organizerMessages += 1;
    log.push(`**主办方**：${organizer}`);
    await chat.organizerSays(organizer);
    planner.push({ role: "user", content: organizer });
    sim.push({ role: "assistant", content: organizer });

    let visible = "";
    asked = false;
    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      const reply = await complete(api, plannerModel, planner, defs);
      planner.push({
        role: "assistant",
        content: reply.content ?? null,
        tool_calls: reply.tool_calls,
      });
      if (!reply.tool_calls?.length) {
        visible += reply.content ?? "";
        break;
      }
      if (reply.content) visible += `${reply.content}\n`;
      for (const call of reply.tool_calls) {
        let output: unknown;
        try {
          const input: unknown = JSON.parse(call.function.arguments || "{}");
          if (call.function.name === "ui_ask_choice") {
            asked = true;
            visible += `${renderCard(input)}\n`;
            output = { delivered: true };
          } else {
            const tool = tools.tools.find((entry) => entry.definition.name === call.function.name);
            if (!tool) throw new Error("不存在此工具");
            output = await tool.run(chat.owner, input);
            const rejected = (output as { rejected?: unknown[] }).rejected;
            if (rejected?.length) {
              rejections += rejected.length;
              log.push(`- 工具拒绝：${JSON.stringify(rejected)}`);
            }
          }
        } catch (error) {
          output = { error: String(error) };
        }
        planner.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(output) });
      }
    }
    visible = visible.trim();
    log.push(`**AI**：${visible}`);
    await chat.plannerSays(visible || "（只调用了工具）");
    sim.push({ role: "user", content: visible });

    const draft = await tools.getDraft(chat.owner);
    if (draft.missing.length === 0 && !asked) break;
    organizer = ((await complete(api, simModel, sim)).content ?? "").trim() || "先这样";
  }

  const draft = await tools.getDraft(chat.owner);
  return { draft, organizerMessages, rejections, log };
}

/** 不用密钥时，假装成 OpenAI 兼容服务：按案例里的脚本回答，用来检查这个脚本本身 */
function startStub() {
  const byId = new Map(cases.map((entry) => [entry.id, entry]));
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const { model, messages } = JSON.parse(body) as { model: string; messages: Message[] };
      const id = /eval-case:(\w+)/.exec(messages[0]?.content ?? "")?.[1] ?? "";
      const test = byId.get(id)!;
      const reply = (message: Message) =>
        response
          .writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify({ choices: [{ message }] }));
      if (model === "stub-sim") {
        const said = messages.filter((m) => m.role === "assistant").length;
        return reply({ role: "assistant", content: test.turns[said]?.organizer ?? "先这样" });
      }
      const turn = test.turns[messages.filter((m) => m.role === "user").length - 1]!;
      if (messages.at(-1)?.role === "tool") return reply({ role: "assistant", content: turn.say });
      const call = (name: string, input: unknown, n: number): ToolCall => ({
        id: `call_${n}`,
        function: { name, arguments: JSON.stringify(input) },
      });
      const calls = [call("event_propose", { ops: turn.ops }, 1)];
      if (turn.ask) {
        calls.push(
          call(
            "ui_ask_choice",
            {
              questions: turn.ask.map((a) => ({
                question: a.question,
                options: a.options.map((label) => ({ label })),
              })),
            },
            2,
          ),
        );
      }
      reply({ role: "assistant", content: null, tool_calls: calls });
    });
  });
  return new Promise<{ base: string; close: () => void }>((resolve) =>
    server.listen(0, "127.0.0.1", () =>
      resolve({
        base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        close: () => server.close(),
      }),
    ),
  );
}

const started = stub ? await startStub() : undefined;
const key = process.env.EVENT_EVAL_API_KEY ?? process.env.DEEPSEEK_API_KEY;
if (!stub && !key) {
  console.error(
    "没有模型密钥：设置 EVENT_EVAL_API_KEY（或 DEEPSEEK_API_KEY），或者加 --stub 只检查脚本本身",
  );
  process.exit(2);
}
const api = {
  base: started?.base ?? process.env.EVENT_EVAL_BASE_URL ?? "https://api.deepseek.com/v1",
  key: key ?? "stub",
};

const { db: raw, pg } = await createTestDb();
const db = raw as unknown as Db;
const outDir = new URL(
  `tools/eval-event/.runs/${new Date().toISOString().replace(/[:.]/g, "-")}/`,
  root,
);
await mkdir(outDir, { recursive: true });

let failed = 0;
for (const test of cases.filter((entry) => !only || entry.id === only)) {
  for (let run = 1; run <= runs; run += 1) {
    const { draft, organizerMessages, rejections, log } = await converse(db, test, api);
    const findings = checkDraft(test, draft, organizerMessages);
    const bad = findings.filter((item) => !item.ok);
    failed += bad.length;
    console.info(
      `${bad.length ? "✗" : "✓"} ${test.id} #${run}：主办方 ${organizerMessages} 条消息，工具拒绝 ${rejections} 条，${findings.length - bad.length}/${findings.length} 项通过`,
    );
    for (const item of bad)
      console.info(`    ✗ ${item.name}${item.detail ? ` —— ${item.detail}` : ""}`);
    await writeFile(
      new URL(`${test.id}-${run}.md`, outDir),
      `# ${test.title}（第 ${run} 次）\n\n${log.join("\n\n")}\n\n## 草稿\n\n\`\`\`json\n${JSON.stringify(draft, null, 2)}\n\`\`\`\n\n## 检查\n\n${findings.map((f) => `- ${f.ok ? "✓" : "✗"} ${f.name}${f.detail ? `：${f.detail}` : ""}`).join("\n")}\n`,
    );
  }
}
await pg.close();
started?.close();
console.info(failed ? `\n${failed} 项检查没有通过` : "\n全部通过");
console.info(`对话记录在 ${outDir.pathname.replace(root.pathname, "")}`);
process.exit(failed ? 1 : 0);
