import ts from "typescript";
import { agent } from "./librechat-model.mjs";
import { field, inside, literal, name, plainObject, unwrap, walk } from "./librechat-syntax.mjs";

const entry = "packages/api-client/src/conversation.ts";
const gateway = "apps/gateway/src/routes.ts";
const host = agent + "main.ts";
const setup = agent + "index.ts";
const routes = agent + "conversations.ts";
const turns = agent + "turn.ts";
const stream = agent + "librechat.ts";

const isCall = (node, method) =>
  !!node && ts.isCallExpression(node) && name(node.expression) === method;

function imported(file, identifier) {
  return (node) => {
    if (
      !ts.isImportDeclaration(node) ||
      node.moduleSpecifier.text !== file ||
      node.importClause?.isTypeOnly
    )
      return false;
    const bindings = node.importClause?.namedBindings;
    return (
      bindings &&
      ts.isNamedImports(bindings) &&
      bindings.elements.some(
        (item) => !item.isTypeOnly && !item.propertyName && item.name.text === identifier,
      )
    );
  };
}

function initializes(variable, method, check = () => true) {
  return (node) => {
    if (!ts.isVariableDeclaration(node) || name(node.name) !== variable || !node.initializer)
      return false;
    const value = unwrap(node.initializer);
    const call = ts.isAwaitExpression(value) ? value.expression : value;
    return isCall(call, method) && check(call.arguments);
  };
}

function injected([runtime]) {
  return (
    !!runtime &&
    ts.isObjectLiteralExpression(runtime) &&
    runtime.properties.every((prop) => ts.isShorthandPropertyAssignment(prop)) &&
    name(field(runtime, "callAgent")) === "callAgent"
  );
}

function turnRoute(node) {
  return isCall(node, "api.post") && node.arguments[0]?.text === "/conversations/:id/turns";
}

function submits(node) {
  if (!turnRoute(node)) return false;
  const handler = node.arguments.at(-1);
  return (
    ts.isArrowFunction(handler) &&
    isCall(handler.body, "submit") &&
    name(handler.body.arguments[1]) === "runtime"
  );
}

function binds(source, ...fields) {
  return (node) => {
    if (
      !ts.isVariableDeclaration(node) ||
      !ts.isObjectBindingPattern(node.name) ||
      !(node.parent.flags & ts.NodeFlags.Const) ||
      name(node.initializer) !== source
    )
      return false;
    return fields.every((key) =>
      node.name.elements.some(
        (item) =>
          name(item.name) === key &&
          !item.initializer &&
          !item.propertyName &&
          !item.dotDotDotToken,
      ),
    );
  };
}

function requested(node) {
  if (!isCall(node, "request") || !ts.isReturnStatement(node.parent)) return false;
  const block = node.parent.parent;
  if (!ts.isBlock(block) || block.statements.length !== 1 || name(block.parent.name) !== "sendTurn")
    return false;
  const [url, options] = node.arguments;
  return (
    !!url &&
    ts.isTemplateExpression(url) &&
    url.head.text === "/api/conversations/" &&
    url.templateSpans.length === 1 &&
    name(url.templateSpans[0].expression) === "conversationId" &&
    url.templateSpans[0].literal.text === "/turns" &&
    field(options, "method")?.text === "POST"
  );
}

function transmitted(node) {
  if (!isCall(node, "fetch") || !ts.isAwaitExpression(node.parent)) return false;
  if (!plainObject(node.arguments[1])) return false;
  const [url, options] = node.arguments;
  const body = field(options, "body");
  if (name(url) !== "endpoint" || !isCall(body, "JSON.stringify")) return false;
  const message = body.arguments[0];
  if (!message || !ts.isObjectLiteralExpression(message) || message.properties.length !== 4)
    return false;
  return (
    field(options, "method")?.text === "POST" &&
    field(options, "redirect")?.text === "error" &&
    name(field(message, "model")) === "model" &&
    name(field(message, "parent_message_id")) === "runId" &&
    name(field(message, "messages")) === "messages" &&
    field(message, "stream")?.kind === ts.SyntaxKind.TrueKeyword
  );
}

function registered(node) {
  if (!isCall(node, "createApp")) return false;
  const routes = node.arguments[0];
  return (
    !!routes &&
    ts.isArrayLiteralExpression(routes) &&
    routes.elements.some((entry) => name(entry) === "agent.register")
  );
}

function bound(node) {
  if (!ts.isVariableDeclaration(node) || name(node.name) !== "endpoint") return false;
  const url = node.initializer;
  return (
    url &&
    ts.isNewExpression(url) &&
    name(url.expression) === "URL" &&
    url.arguments?.[0]?.text === "/api/agents/v1/chat/completions" &&
    name(url.arguments[1]) === "baseUrl"
  );
}

function disabled(node) {
  if (!ts.isIfStatement(node) || !ts.isPrefixUnaryExpression(node.expression)) return false;
  const condition = node.expression;
  if (condition.operator !== ts.SyntaxKind.ExclamationToken || name(condition.operand) !== "agent")
    return false;
  const branch = node.thenStatement;
  return (
    ts.isThrowStatement(branch) ||
    (ts.isBlock(branch) &&
      branch.statements.length === 1 &&
      ts.isThrowStatement(branch.statements[0]))
  );
}

const chain = new Map([
  [
    entry,
    [
      [null, "发送模块", imported("./transport", "request")],
      ["sendTurn", "对话请求", requested],
    ],
  ],
  [
    gateway,
    [
      [
        null,
        "转发至对话服务",
        (node) =>
          ts.isArrayLiteralExpression(node) &&
          node.elements[0]?.text === "/conversations" &&
          node.elements[1]?.text === "agent",
      ],
    ],
  ],
  [
    host,
    [
      [null, "对话运行时来源", imported("./index", "createAgentRuntime")],
      ["createAgentServiceApp", "启动对话运行时", initializes("agent", "createAgentRuntime")],
      ["createAgentServiceApp", "配置缺失时停用", disabled],
      ["createAgentServiceApp", "挂载对话路由", registered],
    ],
  ],
  [
    setup,
    [
      [null, "LibreChat 适配器来源", imported("./librechat", "createLibreChat")],
      [null, "对话路由来源", imported("./conversations", "conversationRoutes")],
      [
        "createAgentRuntime",
        "读取配置",
        initializes("config", "runtimeConfig", (args) => name(args[0]) === "env"),
      ],
      ["runtimeConfig", "读取原配置", binds("env", "LIBRECHAT_URL", "LIBRECHAT_API_KEY")],
      ["runtimeConfig", "原样传递 LibreChat 配置", checkConfiguration],
      [
        "createAgentRuntime",
        "使用 LibreChat 配置",
        initializes(
          "callAgent",
          "createLibreChat",
          (args) =>
            args.length === 2 &&
            name(args[0]) === "config.LIBRECHAT_URL" &&
            name(args[1]) === "config.LIBRECHAT_API_KEY",
        ),
      ],
      [
        "createAgentRuntime",
        "仅注入 LibreChat 调用",
        initializes("register", "conversationRoutes", injected),
      ],
    ],
  ],
  [
    routes,
    [
      [null, "轮次处理函数来源", imported("./turn", "runTurn")],
      [null, "用户输入路由", turnRoute],
      ["conversationRoutes", "提交用户输入", submits],
      [
        "submit",
        "沿用对话运行时",
        (node) => isCall(node, "runTurn") && name(node.arguments[0]) === "runtime",
      ],
    ],
  ],
  [
    turns,
    [
      [
        "runTurn",
        "执行一轮",
        (node) =>
          isCall(node, "answerTurn") &&
          name(node.arguments[0]) === "runtime" &&
          ts.isAwaitExpression(node.parent),
      ],
      ["answerTurn", "使用注入的调用", binds("runtime", "callAgent")],
      [
        "answerTurn",
        "通过 LibreChat 发送消息",
        (node) =>
          isCall(node, "callAgent") &&
          ts.isForOfStatement(node.parent) &&
          !!node.parent.awaitModifier &&
          name(node.arguments[2]) === "messages",
      ],
      [
        "runTurn",
        "失败明确结束本轮",
        (node) =>
          ts.isBinaryExpression(node) &&
          insideFailure(node) &&
          name(node.left) === "progress.finish" &&
          node.right.text === "error" &&
          node.operatorToken.kind === ts.SyntaxKind.EqualsToken,
      ],
    ],
  ],
  [
    stream,
    [
      ["createLibreChat", "使用 Remote Agents 固定路径", bound],
      ["createLibreChat", "沿用原消息和轮次标识并拒绝重定向", transmitted],
    ],
  ],
]);

function insideFailure(node) {
  for (let item = node.parent; item; item = item.parent) if (ts.isCatchClause(item)) return true;
  return false;
}

function checkConfiguration(node) {
  if (!ts.isReturnStatement(node) || !plainObject(node.expression)) return false;
  const properties = node.expression.properties;
  return (
    properties.every((item) => ts.isShorthandPropertyAssignment(item)) &&
    ["LIBRECHAT_URL", "LIBRECHAT_API_KEY"].every((key) => name(field(node.expression, key)) === key)
  );
}

function rejectFallback(file, node, issue) {
  if (!ts.isCallExpression(node)) return;
  const call = name(node.expression);
  if (file === turns && inside(node, "runTurn") && insideFailure(node) && call !== "console.warn")
    issue(node, "对话失败只能提示重试，不能调用其他实现");
  if (
    file === stream &&
    inside(node, "createLibreChat") &&
    !(transmitted(node) || ["JSON.stringify", "response.body.cancel", "readStream"].includes(call))
  )
    issue(node, "LibreChat 适配器不能使用第二种网络请求或失败回退");
  if (
    file === turns &&
    inside(node, "runTurn") &&
    !["answerTurn", "finishTurn", "console.warn"].includes(call)
  )
    issue(node, "对话轮次不能另行调用模型");
  if (
    file !== stream &&
    ["fetch", "globalThis.fetch", "window.fetch", "axios.post", "https.request"].includes(call)
  )
    issue(node, "对话步骤不能自行发起模型请求");
}

function action(node) {
  return ts.findAncestor(
    node,
    (part) => ts.isFunctionLike(part) || (ts.isStatement(part) && ts.isSourceFile(part.parent)),
  );
}

// 还要核对同文件中接收响应、处理超时的上层函数。例如 receiveTurn 调用 sendMessage。
function includeCallers(turns, calls) {
  for (const fn of turns) {
    if (!fn || !ts.isFunctionDeclaration(fn) || !fn.name) continue;
    for (const call of calls.get(fn.name.text) ?? []) turns.add(action(call));
  }
}

function isDraftCall(node, constants, symbol) {
  const path = node.arguments[0];
  return (
    ["draftStories", "draftApplication"].includes(symbol(node.expression)) ||
    (path &&
      (["creationDraftPath", "applicationDraftPath", "storyDraftPath"].includes(symbol(path)) ||
        /^(?:\/api)?\/conversations\/drafts\//u.test(literal(path, constants))))
  );
}

// 允许同一页面分别提供表单和对话，但不能在发送对话的处理函数里改走起草接口。
export function dialogCalls(issue) {
  const aliases = new Map();
  const turns = new Set();
  const bridges = new Set(["sendTurn"]);
  const calls = new Map();
  const drafts = [];
  function symbol(node) {
    const key = name(node).split(".").at(-1);
    return aliases.get(key) ?? key;
  }
  function observe(node, constants) {
    if (ts.isImportSpecifier(node) && node.propertyName)
      aliases.set(node.name.text, node.propertyName.text);
    if (ts.isImportSpecifier(node) && symbol(node.name) === "ask") {
      const dependency = node.parent.parent.parent.moduleSpecifier;
      if (ts.isStringLiteral(dependency) && dependency.text.endsWith("/assistant-session"))
        bridges.add("ask");
    }
    if (!ts.isCallExpression(node)) return;
    if (bridges.has(symbol(node.expression))) turns.add(action(node));
    else if (ts.isIdentifier(node.expression)) {
      const id = node.expression.text;
      if (!calls.has(id)) calls.set(id, []);
      calls.get(id).push(node);
    }
    if (isDraftCall(node, constants, symbol)) drafts.push(node);
  }
  function finish() {
    if (drafts.length) includeCallers(turns, calls);
    for (const draft of drafts)
      if (ts.findAncestor(draft, (part) => turns.has(part)))
        issue(draft, "对话不能改走表单的单次起草接口");
  }
  return { observe, finish };
}

// 检查每个实际接线位置，缺文件、改挂到其它模块、留下未使用的旧导入都会失败。
export function runtimeContract() {
  const missing = new Set(chain.keys());
  function observe(file, tree, issue) {
    const checks = chain.get(file);
    if (!checks) return;
    missing.delete(file);
    const matched = checks.map(() => 0);
    walk(tree, (node) => {
      checks.forEach(([owner, , accept], index) => {
        if (accept(node) && (!owner || inside(node, owner))) matched[index]++;
      });
      rejectFallback(file, node, issue);
    });
    checks.forEach(([, step], index) => {
      if (matched[index] !== 1) issue(tree, "LibreChat 对话链路应有唯一接线：" + step);
    });
  }
  return { observe, missing };
}
