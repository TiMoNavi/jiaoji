import ts from "typescript";
import path from "node:path";

const clients = new Set([
  "axios",
  "ky",
  "got",
  "undici",
  "node-fetch",
  "http",
  "https",
  "node:http",
  "node:https",
  "ws",
  "superagent",
]);
const transports = new Set(["fetch", "WebSocket", "EventSource", "XMLHttpRequest", "sendBeacon"]);
const globals = new Set(["window", "self", "navigator", "globalThis"]);

export function feature(file) {
  return /^(?:packages\/features\/|@jiaoji\/feature-)([^/]+)/.exec(file)?.[1];
}

export function isBrowserSource(file) {
  return /^(?:apps\/(?:app|site|devtools)|packages\/(?:web-kit|features|blocks|ui|motion))\//.test(
    file,
  );
}

function literal(node) {
  return node && ts.isStringLiteralLike(node) ? node.text : undefined;
}

export function modulePath(node) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
    return literal(node.moduleSpecifier);
  if (ts.isExternalModuleReference(node)) return literal(node.expression);
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
    return literal(node.argument.literal);
  if (
    ts.isCallExpression(node) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === "require"))
  )
    return literal(node.arguments[0]);
}

function target(file, specifier) {
  if (specifier.startsWith(".")) return path.posix.join(path.posix.dirname(file), specifier);
  return specifier;
}

function unwrap(expression) {
  while (
    ts.isParenthesizedExpression(expression) ||
    ts.isAsExpression(expression) ||
    ts.isNonNullExpression(expression)
  )
    expression = expression.expression;
  return expression;
}

function onGlobal(node) {
  if (!node) return false;
  const value = unwrap(node);
  return (
    (ts.isIdentifier(value) && globals.has(value.text)) ||
    (ts.isPropertyAccessExpression(value) &&
      value.name.text === "navigator" &&
      onGlobal(value.expression))
  );
}

function transportReference(node) {
  if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
    const target = unwrap(node.expression);
    if (ts.isIdentifier(target)) return target.text;
  }
  if (ts.isPropertyAccessExpression(node) && onGlobal(node.expression)) return node.name.text;
  if (ts.isElementAccessExpression(node) && onGlobal(node.expression))
    return literal(node.argumentExpression);
  if (ts.isIdentifier(node)) {
    const parent = node.parent;
    if (
      (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
      (ts.isPropertyAssignment(parent) && parent.name === node) ||
      ts.isTypeQueryNode(parent)
    )
      return;
    if (
      (ts.isVariableDeclaration(parent) || ts.isPropertyDeclaration(parent)) &&
      parent.initializer === node
    )
      return node.text;
    if (ts.isCallExpression(parent) && parent.arguments.includes(node)) return node.text;
    if (ts.isShorthandPropertyAssignment(parent)) return node.text;
    if (
      ts.isBinaryExpression(parent) &&
      parent.right === node &&
      parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
    )
      return node.text;
    if (ts.isPropertyAccessExpression(parent) && parent.expression === node) return node.text;
    if (ts.isBindingElement(parent)) {
      const declaration = parent.parent.parent;
      if (ts.isVariableDeclaration(declaration) && onGlobal(declaration.initializer))
        return node.text;
    }
  }
}

function networkImport(specifier) {
  return clients.has(specifier.split("/")[0]);
}

export function checkBoundary(file, node, report) {
  if (!isBrowserSource(file)) return;
  const imported = modulePath(node);
  if (imported) {
    const source = feature(file);
    const destination = feature(target(file, imported));
    if (source && destination && destination !== source) report("feature", imported);
    if (networkImport(imported)) report("network", imported);
  }
  const name = transportReference(node);
  if (name && transports.has(name)) report("network", name);
}
