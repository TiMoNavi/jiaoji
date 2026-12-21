// 不开浏览器，用接口和「画像访谈实验」Agent 聊一轮，方便脚本化试跑。
// 用法（在 lab-librechat 容器里）：
//   node /app/lab/chat.mjs new "第一句话"            开一场新对话，打印 conversationId 和回复
//   node /app/lab/chat.mjs <conversationId> "回答"     接着某场对话说一句
//   node /app/lab/chat.mjs <conversationId>            只打印这场对话的全部消息
// 登录信息从 /app/lab-data/login.json 读，不会打印出来。
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

const base = new URL(process.env.LAB_URL || "http://127.0.0.1:3080");
const credentials = JSON.parse(await readFile("/app/lab-data/login.json", "utf8"));
const [convArg, text] = process.argv.slice(2);
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36";

async function call(path, { method = "GET", body, token, timeout = 30000 } = {}) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {
      "User-Agent": UA,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout),
  });
  const raw = await response.text();
  if (!response.ok)
    throw new Error(`${method} ${path}: HTTP ${response.status} ${raw.slice(0, 300)}`);
  return raw;
}
const json = (raw) => (raw ? JSON.parse(raw) : {});

const { token } = json(await call("/api/auth/login", { method: "POST", body: credentials }));
const agents = json(await call("/api/agents", { token }));
const agent = (agents.data ?? agents.agents ?? agents).find((a) => a.name === "画像访谈实验");
if (!agent) throw new Error("找不到「画像访谈实验」Agent，先跑 seed.mjs");

// 前端的显示规则：一轮里最后一次调工具之后的文字才是回复；之前的文字是过程，折叠起来
// （同时也挡掉了偶尔冒出来的英文开场白）。这里照同一规则打印。
function render(message) {
  if (message.isCreatedByUser) return `【用户】 ${message.text}`;
  const content = message.content ?? [];
  if (!content.length) return `【AI】 ${message.text ?? ""}`;
  const lastTool = content.findLastIndex((p) => p.type === "tool_call");
  const lines = content.map((part, i) => {
    if (part.type === "tool_call") return `  ⚙ ${part.tool_call?.name ?? "tool"}`;
    if (part.type !== "text" || !part.text?.trim()) return null;
    return i < lastTool
      ? `  （过程，界面折叠）${part.text.trim().replace(/\n+/g, " ")}`
      : part.text.trim();
  });
  return `【AI】\n${lines.filter(Boolean).join("\n")}`;
}

async function messages(conversationId) {
  return json(await call(`/api/messages/${conversationId}`, { token }));
}

const isNew = convArg === "new";
const conversationId = isNew ? null : convArg;
let history = conversationId ? await messages(conversationId) : [];

if (!text) {
  for (const m of history) console.info(render(m) + "\n");
  process.exit(0);
}

const parentMessageId = history.length
  ? history[history.length - 1].messageId
  : "00000000-0000-0000-0000-000000000000";
const payload = {
  text,
  sender: "User",
  isCreatedByUser: true,
  messageId: randomUUID(),
  parentMessageId,
  conversationId,
  endpoint: "agents",
  agent_id: agent.id,
  isContinued: false,
};
const started = await call("/api/agents/chat/agents", {
  method: "POST",
  body: payload,
  token,
  timeout: 300000,
});

// 新版接口先返回 streamId，再从 stream 读 SSE；旧版直接返回 SSE
let sse = started;
const head = started.trimStart();
if (head.startsWith("{")) {
  const { streamId, conversationId: cid } = json(started);
  if (!streamId) throw new Error(`没有 streamId：${started.slice(0, 300)}`);
  sse = await call(`/api/agents/chat/stream/${streamId}`, { token, timeout: 600000 });
  if (cid) payload.conversationId = cid;
}
let finalId = null;
for (const event of sse.split(/\r?\n\r?\n/)) {
  const line = event.split(/\r?\n/).find((l) => l.startsWith("data: "));
  if (!line) continue;
  let data;
  try {
    data = JSON.parse(line.slice(6));
  } catch {
    continue;
  }
  if (data.final) {
    payload.conversationId = data.conversation?.conversationId ?? payload.conversationId;
    finalId = data.responseMessage?.messageId;
  }
  if (event.startsWith("event: error") || data.error)
    console.error("错误：", JSON.stringify(data).slice(0, 500));
}

const convId = payload.conversationId;
console.info(`conversationId: ${convId}`);
history = await messages(convId);
const reply = history.find((m) => m.messageId === finalId) ?? history[history.length - 1];
console.info(render(reply));
