import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import { libreChatGuard } from "./librechat-guard.mjs";

const agent = "services/agent/src/";
const client = "packages/api-client/src/conversation.ts";
const gateway = "apps/gateway/src/routes.ts";
const turns = agent + "turn.ts";
const remote = agent + "librechat.ts";
const setup = agent + "index.ts";
const host = agent + "main.ts";
const routes = agent + "conversations.ts";
const independent = agent + "drafts/model.ts";
const creation = "packages/server/src/creation-draft/index.ts";
const prompt = "packages/server/src/creation-draft/prompt.ts";
const matcher = "services/match/src/llm.ts";
const photo = "services/material/src/parser.ts";
const chain = [client, gateway, host, setup, routes, turns, remote];
const singles = [
  creation,
  prompt,
  independent,
  matcher,
  photo,
  "services/event/src/draft.ts",
  agent + "creation-draft/index.ts",
  agent + "librechat-agents.ts",
];
const original = new Map(
  [...chain, ...singles].map((file) => [
    file,
    readFileSync(new URL("../../" + file, import.meta.url), "utf8").replaceAll("\r\n", "\n"),
  ]),
);

function parse(file, source) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  assert.equal(tree.parseDiagnostics.length, 0, file + " 的测试片段语法错误");
  return tree;
}

const core = new Map(chain.map((file) => [file, parse(file, original.get(file))]));
function inspect(file, source) {
  const guard = libreChatGuard();
  for (const [path, tree] of core) if (path !== file) guard.observe(path, tree);
  if (source !== undefined) guard.observe(file, parse(file, source));
  return guard.results();
}

function rejected(file, source, pattern) {
  const issues = inspect(file, source);
  assert.ok(
    issues.some((issue) => issue.file === file && issue.line > 0 && pattern.test(issue.reason)),
    file + " " + JSON.stringify(issues),
  );
}

function changed(file, before, after, pattern = /./u) {
  const source = original.get(file);
  assert.ok(source.includes(before), file + " 的被测接线已变更");
  rejected(file, source.replace(before, after), pattern);
}

test("实际客户端、网关、服务、轮次、Remote Agents 逐段相接，并保留四种单次模型和助手同步", () => {
  const guard = libreChatGuard();
  for (const [file, source] of original) guard.observe(file, parse(file, source));
  assert.deepEqual(guard.results(), []);
});

test("漏扫任何运行链文件不能报告通过", () => {
  for (const file of chain) rejected(file, undefined, /缺少/u);
});

test("悄悄改客户端路径、网关归属、宿主失败开关或用户提交路由都会失败", () => {
  changed(client, "/turns`", "/direct`");
  changed(gateway, '["/conversations", "agent"]', '["/conversations", "event"]');
  changed(host, "if (!agent) {", "if (!agent) { return direct();");
  changed(routes, "submit(c, runtime, authenticate", "submit(c, other, authenticate");
  changed(routes, 'from "./turn"', 'from "./local"');
});

test("保留原导入但改用直连、切换配置、替换注入或只在失败时回退都会失败", () => {
  changed(setup, "const callAgent = createLibreChat(", "const callAgent = localModel(");
  changed(setup, "config.LIBRECHAT_URL, config.LIBRECHAT_API_KEY", "env.OTHER_URL, env.OTHER_KEY");
  changed(setup, "redis, store, callAgent, agentOf", "redis, store, callAgent: fallback, agentOf");
  changed(setup, "redis, store, callAgent, agentOf", "redis, store, callAgent, agentOf, ...other");
  changed(turns, "of callAgent(", "of localCompletion(");
  changed(
    turns,
    'progress.finish = "error";',
    'await localRuntime(request); progress.finish = "error";',
    /失败/u,
  );
  changed(
    turns,
    "await answerTurn(runtime, request, progress);",
    "await answerTurn(runtime, request, progress).catch(useOther);",
  );
});

test("Remote Agents 的 URL、重定向、提交内容、额外回退请求均有约束", () => {
  changed(remote, "/api/agents/v1/chat/completions", "/v1/chat/completions");
  changed(remote, 'redirect: "error"', 'redirect: "follow"');
  changed(remote, 'redirect: "error"', 'redirect: "error", ...other');
  changed(remote, "parent_message_id: runId", "parent_message_id: otherId");
  changed(remote, "await fetch(endpoint,", "await fetch(other,");
  changed(
    remote,
    "yield* readStream(response.body);",
    "yield* readStream(response.body); await fetch(other);",
  );
});

test("直连检测覆盖产品各层和新增模块，不按 Agent 文件名判断", () => {
  const code =
    'const part = "chat/"; const path = origin + "/" + part + "completions"; send(path, options);';
  for (const file of [
    "apps/app/lib/help.ts",
    "services/agent/src/answers/charts.ts",
    "services/activity/src/modules/new/run.ts",
    "packages/features/event/src/reader.tsx",
  ]) {
    rejected(file, code, /模型地址/u);
  }
});

test("非标准地址也不能串历史、主动调用工具或支持厂商会话", () => {
  const file = "services/assistant/src/consult.ts";
  for (const code of [
    'post(url, JSON.stringify({messages: [...history, {role:"user",content}]}))',
    "post(url, {model,input,tools})",
    'const key = "tools"; post(url, {model,[key]: actions})',
    'await client["chat"].completions.create(options)',
    "const output = client.responses.create(options)",
    "const command = reply.choices[0].message.tool_calls",
    "send({previous_response_id:id})",
    'const client = new (await import("openai")).default()',
    'import {generateText as answer} from "ai"; answer(data)',
    'export { ChatOpenAI } from "@langchain/openai"',
    'const provider = require("@anthropic-ai/sdk")',
  ])
    rejected(file, code, /模型|工具|会话/u);
});

test("单次起草不能附加工具、流式续写、动态对象、助手历史或用户对话记录", () => {
  changed(independent, 'thinking: { type: "disabled" },', "tools: [fn],");
  changed(independent, "max_tokens: task.tokens,", "...more,");
  changed(independent, "messages: [", "messages: [...history,");
  changed(matcher, 'role: "user"', 'role: "assistant"');
  changed(photo, "imageRequest(webp, model),", "JSON.stringify(dynamic),");
  changed(creation, "stream: false", "stream: true");
  changed(
    prompt,
    "JSON.stringify({ idea, choices, background })",
    "JSON.stringify({ history, idea, choices, background })",
  );
  changed(prompt, 'role: "system"', 'role: "tool"');
});

test("产品代码不能导入测试替身或用别名把独立模型接回对话", () => {
  const file = "services/agent/src/answers/new.ts";
  for (const code of [
    'import { answer } from "../../test/chat"',
    'const lab = require("../../../tools/eval-event/llm")',
    'const folder="../test/"; await import(folder + "helper")',
    'export * from "../../service.spec.ts"',
    'import {complete as alternate} from "../drafts/model"',
    'import {createCreationDrafter as retry} from "@jiaoji/server"',
    'import {createDeepseekClient as direct} from "@jiaoji/match/llm"',
    "const model=process.env.DEEPSEEK_API_KEY",
  ])
    rejected(file, code, /测试|直连|起草|独立/u);
});

test("失败分支不能转用另一套会话，单次输入必须沿用已核对的构造函数", () => {
  changed(
    remote,
    "yield* readStream(response.body);",
    "if (!response.ok) return alternate(messages); yield* readStream(response.body);",
  );
  changed(setup, "return { LIBRECHAT_URL,", "return { LIBRECHAT_URL: another,");
  changed(creation, 'from "./prompt"', 'from "./unreviewed"');
  changed(
    creation,
    "complete(options, spec.id, payload, signal)",
    "complete(options, spec.id, alternate, signal)",
  );
  changed(
    matcher,
    "requestOptions(options, body, req.supplementSignal)",
    "requestOptions(options, other, req.supplementSignal)",
  );
});

test("名称相似、类型、注释、使用量计数和静态演示消息不会误报", () => {
  const file = "packages/features/event/src/help.ts";
  const source =
    '// fetch("/v1/chat/completions")\ninterface Example { messages:string[]; tool_calls:string[] }\nconst totals={model,prompt:2,completion:3}; const room={messages:[{role:"user",content:"你好"}]}; const tools=["toolName"];';
  assert.deepEqual(inspect(file, source), []);
});
