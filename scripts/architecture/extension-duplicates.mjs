import ts from "typescript";

// 比对连续 80 个执行记号，且必须含至少三处行为。声明外形、长文案、纯类型相同不算复制。
const width = 80;
const behavior = new Set([
  "if",
  "for",
  "while",
  "switch",
  "return",
  "await",
  "do",
  "throw",
  "=>",
  "?",
  "&&",
  "||",
  "??",
  "catch",
  "const",
  "let",
]);

function token(node, tree) {
  if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateLiteralToken(node))
    return "STR";
  if (ts.isNumericLiteral(node)) return "NUM";
  if (ts.isIdentifier(node)) {
    const parent = node.parent;
    const member = ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent);
    if (!member || parent.name !== node) return "$";
  }
  return node.getText(tree);
}

function terms(tree) {
  const result = [];
  function visit(node) {
    if (
      ts.isTypeNode(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isImportDeclaration(node) ||
      ts.isExportDeclaration(node) ||
      ts.isImportEqualsDeclaration(node)
    )
      return;
    const children = node.getChildren(tree);
    if (children.length) return children.forEach(visit);
    if (
      node.kind === ts.SyntaxKind.EndOfFileToken ||
      node.kind === ts.SyntaxKind.SemicolonToken ||
      node.kind === ts.SyntaxKind.JSDocComment
    )
      return;
    const word = token(node, tree);
    if (!word) return;
    const line = tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;
    result.push({ word, line });
  }
  visit(tree);
  return result;
}

function* sequences(tree) {
  const words = terms(tree);
  let actions = 0;
  for (let i = 0; i < words.length; i++) {
    if (behavior.has(words[i].word)) actions++;
    if (i >= width && behavior.has(words[i - width].word)) actions--;
    if (i + 1 < width || actions < 3) continue;
    const start = i + 1 - width;
    const text = words
      .slice(start, i + 1)
      .map(({ word }) => word)
      .join("\0");
    yield { text, line: words[start].line };
  }
}

export function duplicates() {
  const seen = new Map();
  const issues = [];
  function observe(file, tree, owner) {
    if (!owner) return;
    const reported = new Set();
    for (const { text, line } of sequences(tree)) {
      const other = seen.get(text);
      if (!other) {
        seen.set(text, { file, line, owner });
      } else if (owner !== other.owner && !reported.has(other.file)) {
        reported.add(other.file);
        issues.push({ file, line, reason: "扩展逻辑重复", detail: other.file + ":" + other.line });
      }
    }
  }
  return { observe, issues };
}
