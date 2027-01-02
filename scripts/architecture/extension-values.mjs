import ts from "typescript";
import { posix } from "node:path";

// 不执行源码。只折叠可静态确定的声明，符号按块作用域绑定，避免同名形参覆盖外层。
export function unwrap(node) {
  while (
    node &&
    (ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isTypeAssertionExpression(node))
  ) {
    node = node.expression;
  }
  return node;
}

const scope = (node) =>
  ts.isBlock(node) ||
  ts.isFunctionLike(node) ||
  ts.isSourceFile(node) ||
  ts.isModuleBlock(node) ||
  ts.isForOfStatement(node) ||
  ts.isForStatement(node);

function bind(bindings, id, data) {
  let owner = id.parent;
  while (!scope(owner)) owner = owner.parent;
  if (!bindings.has(owner)) bindings.set(owner, new Map());
  bindings.get(owner).set(id.text, data);
}

function find(bindings, id) {
  for (let parent = id.parent; parent; parent = parent.parent) {
    const record = bindings.get(parent)?.get(id.text);
    if (record) return record;
  }
}

function memberType(type, name) {
  if (!type || !ts.isTypeLiteralNode(type)) return type?.getText() ?? "";
  return type.members.find((entry) => entry.name?.text === name)?.type?.getText() ?? "";
}

function pattern(bindings, parent, node, collection, prefix = "") {
  const names = node.elements.map((item) => item.propertyName?.text ?? item.name?.text);
  const navigation = names.includes("index") && names.includes("advance");
  for (const item of node.elements) {
    if (!ts.isBindingElement(item)) continue;
    const key = item.propertyName ?? item.name;
    if (!ts.isIdentifier(item.name)) {
      pattern(bindings, parent, item.name, collection, prefix + key.text + ".");
      continue;
    }
    const member = memberType(parent.type, key.text);
    const type = (navigation ? "navigation." : "") + prefix + member;
    bind(bindings, item.name, { init: parent.initializer, type, key, collection });
  }
}

// 记录迭代的来源，等全部声明入表后再跟随局部别名和类型。
function collectionOf(node) {
  if (ts.isVariableDeclaration(node) && ts.isVariableDeclarationList(node.parent)) {
    const loop = node.parent.parent;
    if (ts.isForOfStatement(loop)) return loop.expression;
  }
  if (!ts.isParameter(node) || node.parent.parameters[0] !== node) return;
  const call = node.parent.parent;
  if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) return;
  if (
    /^(?:map|flatMap|find|findLast|filter|some|every|forEach|findIndex|findLastIndex)$/.test(
      call.expression.name.text,
    )
  )
    return call.expression.expression;
}

function collect(tree) {
  const bindings = new WeakMap();
  function visit(node) {
    if (ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isEnumDeclaration(node)) {
      const init = ts.isEnumDeclaration(node) ? node : node.initializer;
      const type = node.type?.getText() ?? "";
      const collection = collectionOf(node);
      if (ts.isIdentifier(node.name)) bind(bindings, node.name, { init, type, collection });
      else pattern(bindings, node, node.name, collection);
    }
    if (ts.isImportSpecifier(node)) {
      const path = node.parent.parent.parent.moduleSpecifier.text;
      const source = path.startsWith(".") ? posix.join(posix.dirname(tree.fileName), path) : path;
      bind(bindings, node.name, { source, name: (node.propertyName ?? node.name).text });
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return (id) => find(bindings, id);
}

function frozen(node) {
  return ts.isCallExpression(node) && node.expression.getText() === "Object.freeze";
}

function property(node, key, read) {
  if (!node) return;
  if (ts.isArrayLiteralExpression(node)) return node.elements[Number(key)];
  const fields = ts.isObjectLiteralExpression(node)
    ? node.properties
    : ts.isEnumDeclaration(node)
      ? node.members
      : [];
  const field = fields.find((item) => item.name && read(item.name) === key);
  if (field) return ts.isShorthandPropertyAssignment(field) ? field.name : field.initializer;
}

function joined(node, string) {
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const a = string(node.left);
    const b = string(node.right);
    if (a !== undefined && b !== undefined) return a + b;
  }
  if (ts.isTemplateExpression(node)) {
    let result = node.head.text;
    for (const part of node.templateSpans) {
      const value = string(part.expression);
      if (value === undefined) return;
      result += value + part.literal.text;
    }
    return result;
  }
}

export function constantId(file, name) {
  return "\0" + file.replace(/\.[cm]?[jt]sx?$/, "").replace(/\/index$/, "") + ":" + name;
}

function trackedCollection(description) {
  return (
    /(?:^|\.)(?:phases|steps|timeline)$|\b(?:Event|Activity)(?:Phase|Step)\b/i.test(description) ||
    /(?:^|\.)(?:startingTemplates|templates|creationGroups\(\))(?:\.\w+\(\))*$|\b(?:StartingTemplate|CreationCard)\b/.test(
      description,
    )
  );
}

export class Values {
  constructor(tree) {
    this.lookup = collect(tree);
  }

  key(node, depth = 0) {
    if (!node) return;
    return ts.isComputedPropertyName(node) ? this.string(node.expression, depth + 1) : node.text;
  }

  resolve(input, depth = 0) {
    const node = unwrap(input);
    if (!node || depth >= 12) return node;
    const next = (value) => this.resolve(value, depth + 1);
    if (frozen(node)) return next(node.arguments[0]);
    let base, member;
    if (ts.isIdentifier(node)) {
      const binding = this.lookup(node);
      if (!binding?.init) return node;
      if (!binding.key) return next(binding.init);
      base = binding.init;
      member = this.key(binding.key, depth + 1);
    } else if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      base = node.expression;
      member = node.name?.text ?? this.string(node.argumentExpression, depth + 1);
    }
    if (member === undefined) return node;
    const child = property(next(base), member, (name) => this.key(name, depth + 1));
    return child ? next(child) : node;
  }

  string(node, depth = 0) {
    if (!node || depth >= 12) return;
    const value = this.resolve(node, depth);
    if (!value) return;
    if (ts.isStringLiteralLike(value) || ts.isNumericLiteral(value)) return value.text;
    if (ts.isIdentifier(value)) {
      const symbol = this.lookup(value);
      return symbol?.source ? constantId(symbol.source, symbol.name) : undefined;
    }
    return joined(value, (part) => this.string(part, depth + 1));
  }

  describe(input, depth = 0) {
    const node = unwrap(input);
    if (!node || depth >= 12) return "";
    const next = (part) => this.describe(part, depth + 1);
    if (ts.isIdentifier(node)) {
      const bound = this.lookup(node);
      const collection = next(bound?.collection);
      const original = trackedCollection(collection) ? collection + ".[]" : next(bound?.init);
      if (bound?.key) return [bound.type, original, this.key(bound.key)].join(".");
      return [bound?.type, original || node.text].join(".");
    }
    if (ts.isPropertyAccessExpression(node)) return next(node.expression) + "." + node.name.text;
    if (ts.isElementAccessExpression(node))
      return next(node.expression) + "." + (this.string(node.argumentExpression) ?? "[]");
    if (ts.isCallExpression(node)) return next(node.expression) + "()";
    if (ts.isNewExpression(node)) return "new." + next(node.expression) + "()";
    return "";
  }
}
