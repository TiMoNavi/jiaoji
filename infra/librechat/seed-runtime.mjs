import { readFile, writeFile } from "node:fs/promises";

const local = new URL("../.local/", import.meta.url);
const credentials = JSON.parse(
  (await readFile(new URL("runtime-login.json", local), "utf8")).trim(),
);
const envFile = new URL("runtime.env", local);
const env = await readFile(envFile, "utf8");
const base = process.env.LIBRECHAT_URL || "http://127.0.0.1:3080";
let token;

async function request(path, body, method = body ? "POST" : "GET") {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const value = await response.text();
  if (!response.ok || value.startsWith("event:"))
    throw new Error(`${path} HTTP ${response.status}`);
  return value ? JSON.parse(value) : {};
}

({ token } = await request("/api/auth/login", credentials));
if (!token) throw new Error("服务账号登录失败");
const name = "交集运行时回声";
const list = await request("/api/agents");
const existing = (list.agents ?? list.data ?? list).find((agent) => agent.name === name);
const agent = await request(
  existing ? `/api/agents/${existing.id}` : "/api/agents",
  {
    name,
    provider: "DeepSeek 官方",
    model: "deepseek-flash",
    model_parameters: {},
    tools: ["echo_mcp_jiaoji-runtime"],
    instructions: "每轮先调用 echo 工具一次来验证委派，再简短回复用户。只引用用户安全输入。",
  },
  existing ? "PATCH" : "POST",
);
if (!agent.id || !agent.tools?.includes("echo_mcp_jiaoji-runtime")) {
  throw new Error("未能给服务账号配置回声工具");
}

// 办活动 Agent：导入 jiaoji-event-planner（每轮自动载入），挂 event 和 ui 两个 MCP 服务的工具。
const skillName = "jiaoji-event-planner";
const skillText = await readFile(
  new URL(`../../skills/${skillName}/SKILL.md`, import.meta.url),
  "utf8",
);
for (const skill of (await request("/api/skills")).skills ?? []) {
  if (skill.name === skillName)
    await request(`/api/skills/${skill._id ?? skill.id}`, null, "DELETE");
}
const form = new FormData();
form.set(
  "file",
  new Blob([skillText.replace(/^---\r?\n/u, "---\nalways-apply: true\n")], {
    type: "text/markdown",
  }),
  "SKILL.md",
);
const imported = await fetch(new URL("/api/skills/import", base), {
  method: "POST",
  headers: {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36",
    Authorization: `Bearer ${token}`,
  },
  body: form,
  signal: AbortSignal.timeout(20000),
});
if (!imported.ok) throw new Error(`导入 Skill 失败 HTTP ${imported.status}`);
const importedSkill = await imported.json();
const skillId =
  (importedSkill.skill ?? importedSkill.data ?? importedSkill)._id ??
  (importedSkill.skill ?? importedSkill.data ?? importedSkill).id;
if (!skillId) throw new Error("导入 Skill 后没有拿到 ID");
const eventName = "交集办活动";
const eventTools = [
  "event_get_draft_mcp_jiaoji-event",
  "event_propose_mcp_jiaoji-event",
  "ui_ask_choice_mcp_jiaoji-ui",
];
const existingEvent = (list.agents ?? list.data ?? list).find((item) => item.name === eventName);
const eventAgent = await request(
  existingEvent ? `/api/agents/${existingEvent.id}` : "/api/agents",
  {
    name: eventName,
    provider: "DeepSeek 官方",
    model: "deepseek-flash",
    model_parameters: {},
    skills_enabled: true,
    skills: [skillId],
    tools: eventTools,
    instructions:
      "你在帮主办方把一个想法变成一场活动，按 jiaoji-event-planner 技能进行。回复用中文。",
  },
  existingEvent ? "PATCH" : "POST",
);
if (!eventAgent.id || !eventTools.every((tool) => eventAgent.tools?.includes(tool))) {
  throw new Error("未能给办活动 Agent 配置工具");
}
let key = env.match(/^LIBRECHAT_API_KEY=(.+)$/m)?.[1]?.trim();
if (!key || key === "bootstrap") {
  ({ key } = await request("/api/api-keys", { name: "jiaoji-agent-runtime" }));
}
if (!key || !/^[\w.-]+$/.test(key)) throw new Error("未能创建 LibreChat API key");
const settings = new Map([
  ["LIBRECHAT_API_KEY", key],
  ["LIBRECHAT_ECHO_AGENT_ID", agent.id],
  ["LIBRECHAT_EVENT_AGENT_ID", eventAgent.id],
]);
const lines = env
  .trimEnd()
  .split(/\r?\n/)
  .filter((line) => !settings.has(line.split("=", 1)[0]));
for (const [name, value] of settings) lines.push(`${name}=${value}`);
await writeFile(envFile, lines.join("\n") + "\n");
console.info("回声 Agent、办活动 Agent 与服务密钥已写入本地运行时环境文件");
