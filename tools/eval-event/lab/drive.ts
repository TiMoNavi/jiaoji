/**
 * 在办活动实验台里跑评测：模拟主办方（DeepSeek）通过真实 API → LibreChat Agent（DeepSeek + Skill + 工具）对话，
 * 最后读数据库里的草稿，用同一套检查打分。在 evlab-api 容器里运行，用法见 README.md。
 *
 *   docker exec jiaoji-event-lab-evlab-api-1 node_modules/.bin/tsx tools/eval-event/lab/drive.ts [--case casual] [--runs 2]
 */
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createDb } from "../../../packages/db/src/index";
import { createEventService } from "../../../apps/api/src/events/service";
import { createEventTools } from "../../../apps/api/src/events/tools";
import { EventDraftView } from "../../../packages/schema/src/index";
import { renderCards } from "../ask-tool";
import { cases } from "../cases";
import type { EvalCase } from "../cases";
import { checkDraft } from "../checks";
import { complete, skill } from "../llm";
import type { Message } from "../llm";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : (args[at + 1] ?? "");
};
const only = flag("case");
const runs = Number(flag("runs") ?? 1);
const MAX_ORGANIZER_MESSAGES = 6;

const api = process.env.LAB_API ?? "http://127.0.0.1:4100";
const userId = process.env.JIAOJI_AGENT_DEV_USER_ID!;
const token = process.env.JIAOJI_AGENT_DEV_TOKEN!;
const deepseek = {
  base: process.env.EVENT_EVAL_BASE_URL ?? "https://api.deepseek.com/v1",
  key: process.env.DEEPSEEK_API_KEY ?? "",
};
const simModel = process.env.EVENT_EVAL_SIM_MODEL ?? "deepseek-flash";
if (!userId || !token || !deepseek.key) throw new Error("缺少实验台环境变量");

const { db } = createDb();
const tools = createEventTools(db, createEventService(db));
const getDraft = async (conversationId: string) =>
  EventDraftView.parse(
    await tools
      .find((entry) => entry.definition.name === "event_get_draft")!
      .run({ userId, conversationId, turn: 0 }, {}),
  );

type Turn = { text: string; cards: string[]; calls: string[]; error?: string };

/** 事件流会回放整场对话的旧事件，用 Last-Event-ID 只读这一轮新的 */
const lastSeen = new Map<string, number>();

/** 发一轮消息，读完这一轮的事件流 */
async function turn(conversationId: string, text: string): Promise<Turn> {
  const response = await fetch(`${api}/api/conversations/${conversationId}/turns`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "Last-Event-ID": String(lastSeen.get(conversationId) ?? 0),
    },
    body: JSON.stringify({ text, module: "event" }),
    signal: AbortSignal.timeout(150_000),
  });
  if (!response.ok) throw new Error(`发送失败：${response.status} ${await response.text()}`);
  const result: Turn = { text: "", cards: [], calls: [] };
  const questions: unknown[] = [];
  for (const block of (await response.text()).split("\n\n")) {
    const id = Number(/^id: (\d+)$/m.exec(block)?.[1]);
    if (id) lastSeen.set(conversationId, Math.max(id, lastSeen.get(conversationId) ?? 0));
    const type = /^event: (.+)$/m.exec(block)?.[1];
    const data = /^data: (.+)$/m.exec(block)?.[1];
    if (!type || !data) continue;
    const payload = JSON.parse(data) as Record<string, unknown> & {
      args?: { question?: string; options?: { label: string }[] };
    };
    if (type === "message.delta") result.text += String(payload.delta ?? "");
    else if (type === "ui.directive" && payload.args) questions.push(payload.args);
    else if (type === "tool.finished") {
      result.calls.push(`${payload.tool}${payload.ok ? "" : "（失败）"}`);
    } else if (type === "run.error") result.error = String(payload.message);
  }
  if (questions.length) result.cards.push(renderCards(questions as never[]));
  return result;
}

async function converse(test: EvalCase) {
  const conversationId = randomUUID();
  const sim: Message[] = [
    {
      role: "system",
      content: `${await skill("skills/sim-organizer/SKILL.md")}\n\n## 你的角色设定\n${test.persona}`,
    },
  ];
  const log: string[] = [];
  let organizer = test.turns[0]!.organizer;
  let count = 0;
  for (; count < MAX_ORGANIZER_MESSAGES;) {
    count += 1;
    log.push(`**主办方**：${organizer}`);
    sim.push({ role: "assistant", content: organizer });
    // 宿主机偶发抖动（Mongo、DNS 超时）会让一轮直接失败：等一会儿重发，不算主办方多说一条
    let reply = await turn(conversationId, organizer);
    for (let retry = 1; reply.error && !reply.text && retry <= 3; retry += 1) {
      log.push(`（这一轮失败：${reply.error}，${retry * 15} 秒后重发）`);
      await new Promise((resolve) => setTimeout(resolve, retry * 15_000));
      reply = await turn(conversationId, organizer);
    }
    const shown = [reply.text.trim(), ...reply.cards].filter(Boolean).join("\n");
    log.push(
      `**AI**：${shown || "（空）"}\n\n工具：${reply.calls.join("、") || "无"}${reply.error ? `\n\n错误：${reply.error}` : ""}`,
    );
    sim.push({ role: "user", content: shown || "（助手没有回复）" });
    if (reply.error) break;
    const draft = await getDraft(conversationId);
    if (draft.missing.length === 0 && reply.cards.length === 0) break;
    organizer = ((await complete(deepseek, simModel, sim)).content ?? "").trim() || "先这样";
  }
  return { draft: await getDraft(conversationId), count, log };
}

const outDir = new URL(
  `../.runs/lab-${new Date().toISOString().replace(/[:.]/g, "-")}/`,
  import.meta.url,
);
await mkdir(outDir, { recursive: true });
let failed = 0;
for (const test of cases.filter((entry) => !only || entry.id === only)) {
  for (let run = 1; run <= runs; run += 1) {
    const { draft, count, log } = await converse(test);
    const findings = checkDraft(test, draft, count);
    const bad = findings.filter((item) => !item.ok);
    failed += bad.length;
    console.info(
      `${bad.length ? "✗" : "✓"} ${test.id} #${run}：主办方 ${count} 条消息，${findings.length - bad.length}/${findings.length} 项通过`,
    );
    for (const item of bad)
      console.info(`    ✗ ${item.name}${item.detail ? ` —— ${item.detail}` : ""}`);
    await writeFile(
      new URL(`${test.id}-${run}.md`, outDir),
      `# ${test.title}（第 ${run} 次）\n\n${log.join("\n\n")}\n\n## 草稿\n\n\`\`\`json\n${JSON.stringify(draft, null, 2)}\n\`\`\`\n\n## 检查\n\n${findings.map((f) => `- ${f.ok ? "✓" : "✗"} ${f.name}${f.detail ? `：${f.detail}` : ""}`).join("\n")}\n`,
    );
  }
}
console.info(failed ? `\n${failed} 项检查没有通过` : "\n全部通过");
console.info(`对话记录在 ${outDir.pathname}`);
process.exit(failed ? 1 : 0);
