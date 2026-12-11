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
  return JSON.parse(value);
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
let key = env.match(/^LIBRECHAT_API_KEY=(.+)$/m)?.[1]?.trim();
if (!key || key === "bootstrap") {
  ({ key } = await request("/api/api-keys", { name: "jiaoji-agent-runtime" }));
}
if (!key || !/^[\w.-]+$/.test(key)) throw new Error("未能创建 LibreChat API key");
const settings = new Map([
  ["LIBRECHAT_API_KEY", key],
  ["LIBRECHAT_ECHO_AGENT_ID", agent.id],
]);
const lines = env
  .trimEnd()
  .split(/\r?\n/)
  .filter((line) => !settings.has(line.split("=", 1)[0]));
for (const [name, value] of settings) lines.push(`${name}=${value}`);
await writeFile(envFile, lines.join("\n") + "\n");
console.info("回声 Agent 与服务密钥已写入本地运行时环境文件");
