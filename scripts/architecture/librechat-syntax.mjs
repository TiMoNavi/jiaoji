import ts from "typescript";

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

export function literal(node, constants, depth = 0) {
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

export function plainObject(node) {
  if (!node || !ts.isObjectLiteralExpression(node)) return false;
  const names = node.properties.map((property) => name(property.name));
  return !names.includes("") && new Set(names).size === names.length;
}

// 同名变量只在当前块内生效，避免把其他函数的局部请求体当成这一次的输入。
export function walkBindings(node, visit, inherited = new Map()) {
  const bindings = ts.isBlock(node) || ts.isFunctionLike(node) ? new Map(inherited) : inherited;
  if ((ts.isVariableDeclaration(node) || ts.isParameter(node)) && ts.isIdentifier(node.name))
    bindings.set(node.name.text, node.initializer);
  visit(node, bindings);
  ts.forEachChild(node, (child) => walkBindings(child, visit, bindings));
}

// 只追踪本文件能确定的普通变量和对象展开，运行时计算出的结构还需要走查。
export function objectKeys(node, bindings, depth = 0) {
  const value = unwrap(node);
  if (!value || depth > 8) return [];
  const read = (expression) => objectKeys(expression, bindings, depth + 1);
  if (ts.isIdentifier(value)) return read(bindings.get(value.text));
  if (!ts.isObjectLiteralExpression(value)) return [];
  return value.properties.flatMap((property) =>
    ts.isSpreadAssignment(property) ? read(property.expression) : name(property.name, bindings),
  );
}
