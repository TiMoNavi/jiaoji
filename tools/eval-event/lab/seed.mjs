// 把 skills/jiaoji-event-planner 导入实验用 LibreChat，创建「办活动实验」Agent 和服务密钥，
// 并把密钥和 Agent ID 写进 .local/lab.env。在 evlab-librechat 容器里运行，用法见 README.md。
// 改了 SKILL.md 之后重新跑一遍即可（会删掉旧版本再导入）。
import { readFile, writeFile } from "node:fs/promises";

const base = new URL(process.env.LAB_URL || "http://127.0.0.1:3080");
const credentials = JSON.parse(await readFile("/app/lab-data/login.json", "utf8"));
const model = process.env.LAB_MODEL || "deepseek-flash";
const server = "jiaoji-event";

async function request(path, { method = "GET", body, token = "" } = {}) {
  const multipart = body instanceof FormData;
  const response = await fetch(new URL(path, base), {
    method,
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body && !multipart ? { "Content-Type": "application/json" } : {}),
    },
    body: multipart || !body ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  if (!response.ok)
    throw new Error(`${method} ${path}: HTTP ${response.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

const list = (r, key) => r[key] ?? r.data ?? (Array.isArray(r) ? r : []);
const { token } = await request("/api/auth/login", { method: "POST", body: credentials });

// 导入 Skill：每轮自动载入（always-apply），不依赖模型自己去调用
const skillName = "jiaoji-event-planner";
for (const skill of list(await request("/api/skills", { token }), "skills")) {
  if (skill.name === skillName)
    await request(`/api/skills/${skill._id ?? skill.id}`, { method: "DELETE", token });
}
const raw = await readFile(`/app/lab-skills/${skillName}/SKILL.md`, "utf8");
const form = new FormData();
form.set(
  "file",
  new Blob([raw.replace(/^---\r?\n/u, "---\nalways-apply: true\n")], { type: "text/markdown" }),
  "SKILL.md",
);
const imported = await request("/api/skills/import", { method: "POST", body: form, token });
const skill = imported.skill ?? imported.data ?? imported;
const skillId = skill._id ?? skill.id;
if (!skillId) throw new Error(`导入后拿不到 Skill ID：${JSON.stringify(imported).slice(0, 300)}`);

const tools = ["event_get_draft", "event_propose", "ui_ask_choice"].map(
  (name) => `${name}_mcp_${server}`,
);
const name = "办活动实验";
const existing = list(await request("/api/agents", { token }), "agents").find(
  (a) => a.name === name,
);
const agent = await request(existing ? `/api/agents/${existing.id}` : "/api/agents", {
  method: existing ? "PATCH" : "POST",
  token,
  body: {
    name,
    description: "jiaoji-event-planner + event 工具，DeepSeek。",
    provider: "DeepSeek 官方",
    model,
    model_parameters: {},
    skills_enabled: true,
    skills: [skillId],
    tools,
    instructions:
      "你在帮主办方把一个想法变成一场活动，按 jiaoji-event-planner 技能进行。回复用中文。",
  },
});
const agentId = agent.id ?? agent.agent?.id;
if (!agentId) throw new Error("没有拿到 Agent ID");

// 服务密钥：每次重新签发
const envFile = "/app/lab-data/lab.env";
const env = await readFile(envFile, "utf8");
const { key } = await request("/api/api-keys", {
  method: "POST",
  token,
  body: { name: "jiaoji-event-lab" },
});
if (!key || !/^[\w.-]+$/.test(key)) throw new Error("未能创建 LibreChat API key");
const settings = new Map([
  ["LIBRECHAT_API_KEY", key],
  ["LIBRECHAT_ECHO_AGENT_ID", agentId],
  ["LIBRECHAT_EVENT_AGENT_ID", agentId],
]);
const lines = env
  .trimEnd()
  .split(/\r?\n/)
  .filter((line) => !settings.has(line.split("=", 1)[0]));
for (const [k, v] of settings) lines.push(`${k}=${v}`);
await writeFile(envFile, lines.join("\n") + "\n");
console.info(JSON.stringify({ agentId, skillId, model, tools }));
