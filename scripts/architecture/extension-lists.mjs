import ts from "typescript";
import { listDomain, tableDomain, surrounding } from "./extension-domain.mjs";

function fields(values, node, depth = 0) {
  const object = values.resolve(node);
  if (!object || depth >= 8 || !ts.isObjectLiteralExpression(object)) return [];
  return object.properties.flatMap((item) => {
    if (ts.isSpreadAssignment(item)) return fields(values, item.expression, depth + 1);
    const source = ts.isShorthandPropertyAssignment(item) ? item.name : item.initializer;
    return [{ key: values.key(item.name), value: values.string(source), source, item }];
  });
}

function itemName(values, element) {
  const item = values.resolve(element);
  if (!item) return;
  if (ts.isArrayLiteralExpression(item)) return values.string(item.elements[0]);
  const source = ts.isCallExpression(item)
    ? item.arguments.find(ts.isObjectLiteralExpression)
    : item;
  const field = fields(values, source).find(({ key }) =>
    /^(?:kind|key|id|target|panel|template)$/.test(key),
  );
  if (
    field?.source &&
    ts.isCallExpression(field.source) &&
    field.source.expression.getText() === "z.literal"
  )
    return values.string(field.source.arguments[0]);
  return field?.value ?? values.string(item);
}

function members(values, node, depth = 0) {
  let list = values.resolve(node);
  if (!list || depth >= 8) return [];
  if (ts.isNewExpression(list) && /^(Set|Map)$/.test(list.expression.getText()))
    list = values.resolve(list.arguments?.[0]);
  if (!list) return [];
  if (ts.isObjectLiteralExpression(list)) return fields(values, list).map((entry) => entry.key);
  if (!ts.isArrayLiteralExpression(list)) return [];
  return list.elements.flatMap((element) =>
    ts.isSpreadElement(element)
      ? members(values, element.expression, depth + 1)
      : [itemName(values, element)],
  );
}

function dispatchTable(node) {
  return /(?:blocks|panels|templates|widgets|handlers|kinds|slots|modules|destinations)$/i.test(
    surrounding(node),
  );
}

function objectList(scope, node, category) {
  const items = fields(scope.values, node);
  const dispatch = dispatchTable(node);
  // 不依赖变量名。EventPhase 的三个必有字段可区别于普通客户资料的 id 和 label。
  const id = items.find((entry) => entry.key === "id")?.value;
  if (id && ["label", "goal"].every((key) => items.some((entry) => entry.key === key)))
    scope.add(node, "step", id);
  const mapping = items.filter(({ source, item }) => {
    if (dispatch || category !== "kind" || ts.isMethodDeclaration(item)) return true;
    if (ts.isShorthandPropertyAssignment(item) || !source) return false;
    return (
      ts.isFunctionLike(source) ||
      ts.isStringLiteralLike(source) ||
      ts.isIdentifier(source) ||
      ts.isNumericLiteral(source)
    );
  });
  scope.group(
    node,
    category,
    mapping.map(({ key }) => key),
    category === "kind" && !dispatch ? 2 : 1,
  );
  scope.group(
    node,
    category,
    items.map(({ value }) => value),
    2,
  );
}

function membership(scope, node) {
  const { values } = scope;
  if (!ts.isPropertyAccessExpression(node.expression)) return;
  const { expression, name } = node.expression;
  if (
    !["get", "has", "includes", "indexOf", "lastIndexOf", "hasOwn", "hasOwnProperty"].includes(
      name.text,
    )
  )
    return;
  const builtin = name.text === "hasOwn";
  const subject = node.arguments[builtin ? 1 : 0];
  const collection = builtin ? node.arguments[0] : expression;
  const category = tableDomain(values, collection, subject);
  if (!category) return;
  scope.group(node, category, members(values, collection), 1);
}

export function inspectLists(scope, node) {
  const { values } = scope;
  if (ts.isCallExpression(node)) return membership(scope, node);
  if (
    ts.isElementAccessExpression(node) ||
    (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InKeyword)
  ) {
    const [table, key] = ts.isElementAccessExpression(node)
      ? [node.expression, node.argumentExpression]
      : [node.right, node.left];
    const category = tableDomain(values, table, key);
    if (category) scope.group(node, category, members(values, table), 1);
    return;
  }
  if (
    !ts.isArrayLiteralExpression(node) &&
    !ts.isObjectLiteralExpression(node) &&
    !ts.isUnionTypeNode(node)
  )
    return;
  const category = listDomain(node);
  if (!category) return;
  if (ts.isObjectLiteralExpression(node)) return objectList(scope, node, category);
  const names = ts.isUnionTypeNode(node)
    ? node.types.filter(ts.isLiteralTypeNode).map((item) => values.string(item.literal))
    : members(values, node);
  if (
    ts.isArrayLiteralExpression(node) &&
    /(?:^|\.)(?:event|activity)?plan$/i.test(surrounding(node))
  )
    scope.group(node, "stepId", names, 2);
  scope.group(node, category, names, category === "kind" && !dispatchTable(node) ? 2 : 1);
}
