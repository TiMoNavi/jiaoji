// 把 skills/jiaoji-profile-builder 导入实验用 LibreChat，并创建或更新「画像访谈实验」Agent。
// 改了 SKILL.md 之后重新跑一遍即可（会删掉旧版本再导入）。用法见 README.md。
import { readFile } from "node:fs/promises";

const base = new URL(process.env.LAB_URL || "http://lab-librechat:3080");
const credentials = JSON.parse(await readFile("/app/lab-data/login.json", "utf8"));
const model = process.env.LAB_MODEL || "deepseek-v4-pro";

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
  if (text.trimStart().startsWith("event:")) {
    for (const event of text
      .trim()
      .split(/\r?\n\r?\n/)
      .reverse()) {
      const data = event.split(/\r?\n/).find((line) => line.startsWith("data: "));
      if (!data) continue;
      const payload = JSON.parse(data.slice(6));
      if (event.startsWith("event: error"))
        throw new Error(`${method} ${path}: ${payload.message ?? payload.error}`);
      return payload;
    }
    throw new Error(`${method} ${path}: 响应为空`);
  }
  return text ? JSON.parse(text) : {};
}

const list = (r, key) => r[key] ?? r.data ?? (Array.isArray(r) ? r : []);
const { token } = await request("/api/auth/login", { method: "POST", body: credentials });

// 导入 Skill：每轮自动载入（always-apply），不依赖模型自己去调用
const skillName = "jiaoji-profile-builder";
for (const skill of list(await request("/api/skills", { token }), "skills")) {
  if (skill.name === skillName)
    await request(`/api/skills/${skill._id ?? skill.id}`, { method: "DELETE", token });
}
const raw = await readFile(`/app/lab-skills/${skillName}/SKILL.md`, "utf8");
const body = raw.replace(/^---\r?\n/u, "---\nalways-apply: true\n");
const form = new FormData();
form.set("file", new Blob([body], { type: "text/markdown" }), "SKILL.md");
const imported = await request("/api/skills/import", { method: "POST", body: form, token });
const skill = imported.skill ?? imported.data ?? imported;
const skillId = skill._id ?? skill.id;
if (!skillId) throw new Error(`导入后拿不到 Skill ID：${JSON.stringify(imported).slice(0, 300)}`);

const toolNames = [
  "profile_get_context",
  "profile_propose",
  "ui_ask",
  "ui_confirm_facts",
  "ui_show_preview",
  "ui_set_stage",
  "ui_request_upload",
  "ui_open_contact_settings",
  "material_list",
  "material_read",
].map((name) => `${name}_mcp_lab`);

const name = "画像访谈实验";
const existing = list(await request("/api/agents", { token }), "agents").find(
  (a) => a.name === name,
);
const agent = await request(existing ? `/api/agents/${existing.id}` : "/api/agents", {
  method: existing ? "PATCH" : "POST",
  token,
  body: {
    name,
    description: "jiaoji-profile-builder + 画像实验工具，DeepSeek。预览页在 http://127.0.0.1:3082",
    provider: "DeepSeek 官方",
    model,
    model_parameters: {},
    skills_enabled: true,
    skills: [skillId],
    tools: toolNames,
    instructions:
      "你在一场线下活动里帮参与者做个人主页，按 jiaoji-profile-builder 技能进行。回复用中文。",
  },
});
console.info(
  JSON.stringify({ agentId: agent.id ?? agent.agent?.id, skillId, model, tools: toolNames.length }),
);
