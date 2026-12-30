import ts from "typescript";
import { selector, notificationSwitch, surrounding, listDomain } from "./extension-domain.mjs";
import { inspectLists } from "./extension-lists.mjs";
import { constantId, Values } from "./extension-values.mjs";

const equality = new Set([
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
]);
const fallback = new Set([ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken]);
const order = new Set([
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
]);
const timeline = /(?:^|\.)(?:phases|steps)$/i;

function compare(scope, node, subject, other, operation) {
  const { values } = scope;
  const value = values.string(other);
  if (!value) return;
  const description = values.describe(subject);
  let category = selector(description, equality.has(operation));
  if (/(?:phases|steps)\.length$/i.test(description)) {
    if (equality.has(operation)) category = "count";
    else return;
  }
  if (order.has(operation) && category !== "step") return;
  scope.add(node, category, value);
}

function binary(scope, node) {
  const operator = node.operatorToken.kind;
  if (!fallback.has(operator) && !equality.has(operator) && !order.has(operator)) return;
  compare(scope, node, node.left, node.right, operator);
  if (!fallback.has(operator)) compare(scope, node, node.right, node.left, operator);
}

function branch(scope, node) {
  const description = scope.values.describe(node.parent.parent.expression);
  const category = notificationSwitch(description, node) ? "notice" : selector(description, true);
  scope.add(node, category, scope.values.string(node.expression));
}

function access(scope, node) {
  const { values } = scope;
  const base = values.describe(node.expression);
  const value = values.string(node.argumentExpression);
  if (timeline.test(base)) scope.add(node, "index", value);
  if (
    /(?:^|\.)(?:block|activity|widget|template|phase|step)?(?:handlers|definitions|modules|blocks|templates|widgets|slots|registry|byKind)$/i.test(
      base,
    )
  )
    scope.add(node, "kind", value);
}

function phaseLength(call) {
  const name = surrounding(call);
  return listDomain(call) === "step" || /(?:phase|step)s?(?:Schema|List)?$/i.test(name);
}

function tuple(scope, node) {
  if (!phaseLength(node)) return;
  const item = ts.isTupleTypeNode(node) ? node : scope.values.resolve(node.arguments[0]);
  if (!item || !(ts.isArrayLiteralExpression(item) || ts.isTupleTypeNode(item))) return;
  if (item.elements.some((entry) => ts.isSpreadElement(entry) || ts.isRestTypeNode(entry))) return;
  scope.add(node, "count", String(item.elements.length));
}

function callCategory(description, node) {
  const name = description.split(".").at(-1);
  if (name === "open" && !/\b(?:window|globalThis)\./.test(description)) return "block";
  if (
    /^(?:of|closed|blockDefinition|widgetDefinition|renderActivities|openPanel|setPanel|openSlot|getBlock|findSlot|activityModule)$/i.test(
      name,
    )
  )
    return "block";
  if (
    /^(?:get|has|set|delete)$/.test(name) &&
    /\b(?:Map|Set|of|byKind|definitions|registry|modules|blocks|templates|handlers|slots)\b/i.test(
      description.slice(0, -name.length),
    )
  )
    return "kind";
  if (/^(?:eventTemplate|getTemplate|templateDefinition)$/.test(name)) return "template";
  if (/^(?:default|catch)$/.test(name)) return selector(surrounding(node));
  if (name === "length" && phaseLength(node)) return "count";
  if (name === "at" && timeline.test(description.slice(0, -3))) return "index";
  if (/^(?:useState|useRef)$/.test(name)) return selector(node.typeArguments?.[0]?.getText() ?? "");
}

function call(scope, node) {
  const { values } = scope;
  const [first, second] = node.arguments;
  if (!first) return;
  const description = values.describe(node.expression);
  if (/(?:^|\.)tuple$/.test(description)) tuple(scope, node);
  if (/(?:^|\.)goBack$/.test(description) && second)
    scope.add(node, "block", values.string(second));
  if (/(?:^|\.)(?:eq|ne|is|equals)$/.test(description) && second) {
    compare(scope, node, first, second, ts.SyntaxKind.EqualsEqualsEqualsToken);
    compare(scope, node, second, first, ts.SyntaxKind.EqualsEqualsEqualsToken);
  }
  const category = callCategory(description, node);
  if (category) scope.add(node, category, values.string(first));
}

function selection(scope, node) {
  const name = scope.values.key(node.name);
  if (!/^(?:panel|blockKind|activityKind|widgetKind|templateId|eventKind|phaseId)$/.test(name))
    return;
  let source = node.initializer;
  if (source && ts.isJsxExpression(source)) source = source.expression;
  scope.add(node, selector(name), scope.values.string(source));
}

function property(scope, node) {
  const name = scope.values.key(node.name);
  const value = scope.values.string(node.initializer);
  if (!name || !value) return;
  if (
    /^(?:template(?:_?id)?|event_?kind|(?:current|initial|active|manual)_?(phase|step)(?:_?id)?)$/i.test(
      name,
    )
  )
    scope.add(node, selector(name), value);
  if (name === "id" && /(?:phase|step)(?:s|Plan|Config)?$/i.test(surrounding(node.parent)))
    scope.add(node, "step", value);
}

function exportsOf(scope, node) {
  if (!node.modifiers?.some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword)) return;
  for (const declaration of node.declarationList.declarations) {
    if (!ts.isIdentifier(declaration.name)) continue;
    const value = scope.values.string(declaration.initializer);
    if (value) scope.symbols.set(constantId(scope.file, declaration.name.text), value);
  }
}

export function inspectNames(file, tree, symbols, record) {
  const values = new Values(tree);
  const group = (node, category, items, min) => {
    if (category && items.length >= min) record(node, category, items, min);
  };
  const add = (node, category, value) => {
    if (category && value) group(node, category, [value], 1);
  };
  const scope = { file, values, group, add, symbols };
  function visit(node) {
    if (ts.isBinaryExpression(node)) binary(scope, node);
    if (ts.isCaseClause(node)) branch(scope, node);
    if (ts.isTupleTypeNode(node)) tuple(scope, node);
    if (ts.isElementAccessExpression(node)) access(scope, node);
    if (ts.isCallExpression(node)) call(scope, node);
    if (ts.isPropertyAssignment(node)) property(scope, node);
    if (ts.isJsxAttribute(node) || ts.isParameter(node)) selection(scope, node);
    if (ts.isVariableStatement(node)) exportsOf(scope, node);
    inspectLists(scope, node);
    ts.forEachChild(node, visit);
  }
  visit(tree);
}
