import ts from "typescript";
import { modulePath } from "./boundaries.mjs";

export const agent = "services/agent/src/";
const server = "packages/server/src/creation-draft/";
const model = agent + "drafts/model.ts";
const matcher = "services/match/src/llm.ts";
const photo = "services/material/src/parser.ts";
const creation = server + "index.ts";
const remote = agent + "librechat.ts";

// 放行的是四种已经核过请求结构的单次调用，新增起草复用公共引擎。
const sites = new Map([
  [model, ["complete", "complete"]],
  [matcher, ["requestBody", "createDeepseekClient"]],
  [photo, ["imageRequest", "createDeepseekPhotoDescriber"]],
  [creation, ["body", "complete"]],
]);

const sdk =
  /^(?:openai|ai|@ai-sdk|@anthropic-ai|@google\/(?:genai|generative-ai)|@mistralai|@langchain|langchain|ollama|deepseek(?:-sdk)?|cohere-ai)(?:\/|$)/u;
const testOnly =
  /(?:^|\/)(?:tests?|__tests__|fixtures|tools\/(?:eval-[^/]+|profile-trial)|scripts\/e2e)(?:\/|$)|\.(?:test|spec)(?:\.|$)/u;
const endpoint =
  /(?:\/chat\/completions|\/v\d+(?:beta)?\/(?:messages|responses|completions)|:streamGenerateContent|:generateContent|api\.(?:deepseek|openai|anthropic)\.com)/iu;
const forbidden =
  /^(?:tool_calls?|tool_choice|tool_call_id|function_call|parallel_tool_calls|previous_response_id|assistant_id|thread_id|toolChoice)$/u;
const modelCalls =
  /(?:^|\.)(?:chat\.completions\.(?:create|stream)|responses\.create|messages\.(?:create|stream)|generateText|streamText|generateContent|bindTools|invokeModel|runAgent)$/u;

export function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, (child) => {
    walk(child, visit);
  });
}

export function unwrap(node) {
  while (
    node &&
    (ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSatisfiesExpression(node))
  )
    node = node.expression;
  return node;
}

function literal(node, constants, depth = 0) {
  if (!node || depth > 8) return "";
  node = unwrap(node);
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isIdentifier(node)) return literal(constants?.get(node.text), constants, depth + 1);
  const read = (part) => literal(part, constants, depth + 1);
  if (ts.isTemplateExpression(node))
    return (
      node.head.text +
      node.templateSpans.map((span) => read(span.expression) + span.literal.text).join("")
    );
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken)
    return read(node.left) + read(node.right);
  return "";
}

export function name(node, constants) {
  node = unwrap(node);
  if (!node) return "";
  if (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) return node.text;
  if (ts.isComputedPropertyName(node)) return literal(node.expression, constants);
  if (ts.isPropertyAccessExpression(node))
    return name(node.expression, constants) + "." + node.name.text;
  if (ts.isElementAccessExpression(node))
    return name(node.expression, constants) + "." + literal(node.argumentExpression, constants);
  return "";
}

export function inside(node, title) {
  for (let owner = node.parent; owner; owner = owner.parent) {
    if (ts.isFunctionLike(owner) && owner.name?.text === title) return true;
  }
  return false;
}

export function field(object, key, constants) {
  if (!object || !ts.isObjectLiteralExpression(object)) return;
  const entry = object.properties.find((item) => name(item.name, constants) === key);
  if (entry) return unwrap(entry.initializer ?? entry.name);
}

function role(node) {
  if (
    !ts.isObjectLiteralExpression(node) ||
    node.properties.length !== 2 ||
    !field(node, "content")
  )
    return "";
  const value = field(node, "role");
  return value && ts.isStringLiteralLike(value) ? value.text : "";
}

function optionalSystem(node) {
  if (!ts.isSpreadElement(node)) return false;
  const choice = unwrap(node.expression);
  if (!ts.isConditionalExpression(choice)) return false;
  const yes = choice.whenTrue,
    no = choice.whenFalse;
  return (
    ts.isArrayLiteralExpression(no) &&
    !no.elements.length &&
    ts.isArrayLiteralExpression(yes) &&
    yes.elements.length === 1 &&
    role(yes.elements[0]) === "system"
  );
}

function oneTurn(messages) {
  if (!messages || !ts.isArrayLiteralExpression(messages)) return false;
  const rows = messages.elements;
  if (!rows.length || rows.length > 2 || role(rows.at(-1)) !== "user") return false;
  if (rows.length === 2 && role(rows[0]) !== "system" && !optionalSystem(rows[0])) return false;
  let previous = false;
  walk(messages, (node) => {
    if (
      ts.isIdentifier(node) &&
      /^(?:messages|history|dialogue|conversation|pastTurns|previousMessages|toolCalls)$/iu.test(
        node.text,
      )
    )
      previous = true;
  });
  return !previous;
}

export function plainObject(node) {
  if (!node || !ts.isObjectLiteralExpression(node)) return false;
  const names = node.properties.map((property) => name(property.name));
  return !names.includes("") && new Set(names).size === names.length;
}

function directBody(file, object, keys) {
  const encode = object.parent;
  if (
    !ts.isCallExpression(encode) ||
    name(encode.expression) !== "JSON.stringify" ||
    encode.arguments.length !== 1
  )
    return false;
  if (file !== model && !ts.isReturnStatement(encode.parent)) return false;
  const builder = sites.get(file)?.[0];
  if (!builder || !inside(object, builder)) return false;
  if (
    keys.some(
      (key) =>
        ![
          "messages",
          "model",
          "thinking",
          "response_format",
          "temperature",
          "max_tokens",
          "stream",
        ].includes(key),
    )
  )
    return false;
  if (!field(object, "model") || new Set(keys).size !== keys.length) return false;
  const stream = field(object, "stream");
  if (stream && stream.kind !== ts.SyntaxKind.FalseKeyword) return false;
  const messages = field(object, "messages");
  if (file === creation)
    return (
      messages && ts.isCallExpression(messages) && name(messages.expression) === "creationPrompt"
    );
  return oneTurn(messages);
}

function inspectObject(file, node, constants, issue, counts) {
  const keys = node.properties.map((prop) => name(prop.name, constants));
  const has = (key) => keys.includes(key);
  const serialized =
    ts.isCallExpression(node.parent) && name(node.parent.expression) === "JSON.stringify";
  if (keys.some((key) => forbidden.test(key))) issue(node, "产品不能自行指定工具或继续厂商会话");
  if (
    has("model") &&
    has("tools") &&
    !(file === agent + "librechat-agents.ts" && inside(node, "agentSettings") && !has("messages"))
  )
    issue(node, "不能在模型请求中自主装配工具");
  const usage = has("completion") && has("prompt") && !serialized && !has("tools");
  const completion = has("model") && !usage && (has("input") || has("prompt") || has("contents"));
  if (!completion && !(has("messages") && (has("model") || has("tools") || serialized))) return;
  if (
    file === remote &&
    inside(node, "createLibreChat") &&
    has("parent_message_id") &&
    keys.length === 4 &&
    has("stream")
  )
    return;
  if (!directBody(file, node, keys))
    issue(node, "模型请求必须走 LibreChat 或使用无工具、无历史的单次起草");
  else counts.body++;
}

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
}

function targetAllowed(file, node) {
  if (file === remote)
    return (
      inside(node, "createLibreChat") &&
      ts.isStringLiteralLike(node) &&
      node.text === "/api/agents/v1/chat/completions"
    );
  if (file === model)
    return ts.isVariableDeclaration(node.parent) && name(node.parent.name) === "endpoint";
  if (file === agent + "creation-draft/index.ts" || file === "services/event/src/draft.ts") {
    const parent = ts.isBinaryExpression(node.parent) ? node.parent.parent : node.parent;
    return node.text === "https://api.deepseek.com/v1" && name(parent.name) === "baseUrl";
  }
  const sender = sites.get(file)?.[1];
  return !!sender && inside(node, sender);
}

function inspectText(file, node, constants, issue) {
  if (
    !ts.isStringLiteralLike(node) &&
    !ts.isTemplateExpression(node) &&
    !(ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken)
  )
    return;
  if (!endpoint.test(literal(node, constants))) return;
  if (!targetAllowed(file, node)) issue(node, "发现独立模型地址，请通过 LibreChat 对话");
}

function sendsCheckedBody(file, options) {
  if (!plainObject(options)) return false;
  const body = field(options, "body");
  if (file === creation) return name(body) === "body";
  if (!body || !ts.isCallExpression(body)) return false;
  if (file === photo) return name(body.expression) === "imageRequest";
  return (
    file === model &&
    name(body.expression) === "JSON.stringify" &&
    plainObject(body.arguments[0]) &&
    !!field(body.arguments[0], "messages")
  );
}

function checkedMatcher(constants) {
  const body = constants.get("body"),
    init = constants.get("init");
  return (
    body &&
    ts.isCallExpression(body) &&
    name(body.expression) === "requestBody" &&
    init &&
    ts.isCallExpression(init) &&
    name(init.expression) === "requestOptions" &&
    name(init.arguments[1]) === "body"
  );
}

function inspectCall(file, node, constants, issue, counts) {
  const call = name(node.expression, constants);
  if (modelCalls.test(call)) issue(node, "产品不能自行调用模型或绑定工具");
  if (file === creation && call === "complete" && name(node.arguments[2]) !== "payload")
    issue(node, "起草不能替换单次输入");
  if (!sites.has(file)) return;
  const sender = sites.get(file)[1];
  if (!inside(node, sender)) return;
  const options = node.arguments[1];
  if (file === matcher && call === "doFetch" && name(options) === "init") {
    counts.send++;
    if (
      !checkedMatcher(constants) ||
      !literal(node.arguments[0], constants).endsWith("/chat/completions")
    )
      issue(node, "匹配评估地址已改变");
    return;
  }
  if (!field(options, "body")) return;
  counts.send++;
  const target = unwrap(node.arguments[0]);
  const url = ts.isNewExpression(target) ? target.arguments?.[0] : target;
  const direct =
    file === model
      ? name(target) === "endpoint"
      : literal(url, constants).endsWith("/chat/completions");
  if (!direct || !sendsCheckedBody(file, options) || field(options, "method")?.text !== "POST")
    issue(node, "单次调用的发送方式已改变，请核对模型用途");
}

function inspectProperty(file, node, constants, issue) {
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    const property = ts.isPropertyAccessExpression(node)
      ? node.name.text
      : literal(node.argumentExpression, constants);
    if (forbidden.test(property)) issue(node, "产品不能读取模型返回的工具指令或续接厂商会话");
    if (
      sites.has(file) &&
      ["tools", "functions", "messages", "stream"].includes(property) &&
      ts.isBinaryExpression(node.parent) &&
      node.parent.left === node
    )
      issue(node, "单次模型请求不允许事后追加会话或工具");
  }
}

function inspectPromptImport(file, tree, issue) {
  if (
    file === creation &&
    !tree.statements.some(
      (item) =>
        ts.isImportDeclaration(item) &&
        item.moduleSpecifier.text === "./prompt" &&
        item.importClause?.namedBindings?.elements?.some(
          (binding) => binding.name.text === "creationPrompt" && !binding.propertyName,
        ),
    )
  )
    issue(tree, "起草须使用经过核对的单次提示构造函数");
}

export function inspectModels(file, tree, issue) {
  const constants = new Map();
  const counts = { body: 0, send: 0 };
  walk(tree, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      constants.set(node.name.text, node.initializer);
    checkImport(node, constants, issue);
    inspectText(file, node, constants, issue);
    if (ts.isObjectLiteralExpression(node)) inspectObject(file, node, constants, issue, counts);
    if (ts.isCallExpression(node)) inspectCall(file, node, constants, issue, counts);
    inspectProperty(file, node, constants, issue);
    if (
      file === server + "prompt.ts" &&
      ts.isReturnStatement(node) &&
      inside(node, "creationPrompt") &&
      !oneTurn(node.expression)
    )
      issue(node, "一次性起草只能含可选系统指令和一个用户输入");
    if (
      file === matcher &&
      ts.isReturnStatement(node) &&
      inside(node, "requestOptions") &&
      (!plainObject(node.expression) || name(field(node.expression, "body")) !== "body")
    )
      issue(node, "匹配评估必须发送原单次请求");
  });
  inspectPromptImport(file, tree, issue);
  if (sites.has(file) && (counts.body !== 1 || counts.send !== 1))
    issue(tree, "单次模型适配器须只有一个已核对的请求和发送位置");
}
