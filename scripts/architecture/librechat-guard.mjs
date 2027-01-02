/** 独立执行 node scripts/architecture/librechat-guard.mjs，整仓检查复用现有的源码树。 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { posix } from "node:path";
import ts from "typescript";
import { sources } from "./scan.mjs";
import { modulePath } from "./boundaries.mjs";
import { agent, modelRequests } from "./librechat-model.mjs";
import { dialogCalls, runtimeContract } from "./librechat-runtime.mjs";
import { literal, name, walkBindings } from "./librechat-syntax.mjs";

const approved = new Map([
  [
    "createCreationDrafter",
    new Set([
      "services/event/src/draft.ts",
      agent + "creation-draft/index.ts",
      "packages/server/src/creation-draft/index.ts",
    ]),
  ],
  [
    "createDeepseekClient",
    new Set([
      "services/match/src/llm.ts",
      "services/match/src/main.ts",
      "services/match/src/runtime.ts",
    ]),
  ],
  [
    "createDeepseekPhotoDescriber",
    new Set(["services/material/src/index.ts", "services/material/src/parser.ts"]),
  ],
  ["draftJson", new Set(["services/event/src/draft.ts", "packages/server/src/json-draft.ts"])],
  // 回复发出前的单次核对。只能在装配处接一次，不能拿来代替对话。
  ["createReviewer", new Set([agent + "drafts/review.ts", agent + "index.ts"])],
  ["createModelDrafter", new Set(["services/event/src/draft.ts", "services/event/src/index.ts"])],
  [
    "createDrafterFromEnv",
    new Set([
      "services/event/src/draft.ts",
      "services/event/src/index.ts",
      "services/event/src/compose/clients.ts",
      "services/event/src/main.ts",
    ]),
  ],
]);

const sdk =
  /^(?:openai|ai|@ai-sdk|@anthropic-ai|@google\/(?:genai|generative-ai)|@mistralai|@langchain|langchain|ollama|deepseek(?:-sdk)?|cohere-ai)(?:\/|$)/u;
const testOnly =
  /(?:^|\/)(?:tests?|__tests__|fixtures|tools\/(?:eval-[^/]+|profile-trial)|scripts\/e2e)(?:\/|$)|\.(?:test|spec)(?:\.|$)/u;

function checkImport(node, constants, issue) {
  let source = modulePath(node);
  if (
    !source &&
    ts.isCallExpression(node) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword || name(node.expression) === "require")
  )
    source = literal(node.arguments[0], constants);
  if (!source) return;
  if (sdk.test(source)) issue(node, "产品不能引入独立模型或对话 SDK");
  if (testOnly.test(source.replaceAll("\\", "/"))) issue(node, "产品不能引用测试或评测程序");
  return source;
}

function useOfAdapter(file, node, constants, issue) {
  const symbol = ts.isIdentifier(node) || ts.isStringLiteralLike(node) ? node.text : "";
  const owners = approved.get(symbol);
  if (owners && !owners.has(file)) issue(node, "对话或新业务不能复用独立模型客户端作为后路");
  const source = checkImport(node, constants, issue);
  if (!source) return;
  const path = source.startsWith(".") ? posix.join(posix.dirname(file), source) : source;
  const target = path.replace(/\.[cm]?[jt]sx?$/u, "").replace(/\/index$/u, "");
  const drafting = [agent + "drafts/index.ts", agent + "drafts/review.ts"];
  if (target === agent + "drafts/model" && !drafting.includes(file))
    issue(node, "独立起草客户端只能供起草入口使用");
  const adapter =
    /^(?:@jiaoji\/(?:agent\/(?:drafts|creation-draft)|match\/llm|material\/parser)|services\/(?:agent\/src\/(?:drafts|creation-draft)|match\/src\/llm|material\/src\/parser)|packages\/server\/src\/creation-draft)(?:\/|$)/u;
  if (!adapter.test(target) || !file.startsWith(agent)) return;
  const mount =
    (file === agent + "main.ts" && ["./drafts", "./creation-draft"].includes(source)) ||
    (file === agent + "index.ts" && source === "./drafts/review");
  if (!mount && !file.startsWith(agent + "drafts/") && !file.startsWith(agent + "creation-draft/"))
    issue(node, "独立起草或评估不能接入对话运行时");
}

function inspectReference(file, node, constants, issue) {
  useOfAdapter(file, node, constants, issue);
  if (!ts.isIdentifier(node) && !ts.isStringLiteralLike(node)) return;
  if (!/^(?:DEEPSEEK|OPENAI|ANTHROPIC|EVENT_DRAFT)_(?:API_KEY|BASE_URL)$/u.test(node.text)) return;
  const known = [
    agent + "drafts/model.ts",
    agent + "drafts/index.ts",
    agent + "creation-draft/index.ts",
    "services/match/src/main.ts",
    "services/match/src/runtime.ts",
    "services/material/src/index.ts",
    "services/event/src/draft.ts",
  ];
  if (!known.includes(file)) issue(node, "对话不能读取直连模型配置");
}

export function libreChatGuard() {
  const runtime = runtimeContract();
  const issues = new Map();
  function observe(file, tree) {
    const issue = (node, reason) => {
      const line = tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;
      issues.set([file, line, reason].join(":"), { file, line, reason });
    };
    const models = modelRequests(file, tree, issue);
    const dialogs = dialogCalls(issue);
    walkBindings(tree, (node, constants) => {
      inspectReference(file, node, constants, issue);
      models.observe(node, constants);
      dialogs.observe(node, constants);
    });
    models.finish();
    dialogs.finish();
    runtime.observe(file, tree, issue);
  }
  function results() {
    const absent = Array.from(runtime.missing, (file) => ({
      file,
      line: 1,
      reason: "缺少 LibreChat 对话链路文件",
    }));
    return [...issues.values(), ...absent];
  }
  function report() {
    const problems = results();
    console.info("LibreChat 对话接线与模型调用违规", problems.length);
    for (const { file, line, reason } of problems) console.error(file + ":" + line + " " + reason);
    return !problems.length;
  }
  return { observe, results, report };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const guard = libreChatGuard();
  for (const folder of ["apps", "packages", "services"]) {
    for (const file of sources(folder)) {
      if (file.endsWith(".json")) continue;
      const source = readFileSync(file, "utf8");
      guard.observe(file, ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true));
    }
  }
  if (!guard.report()) process.exitCode = 1;
}
