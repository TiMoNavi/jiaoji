/** 只用于前后复算。保持第四轮逐行匹配和批次 0 的字典，不把旧样本当成现行拦截规则。 */
import ts from "typescript";
import { counts } from "./extension-scope.mjs";

const blocks = "schedule|checkin|team|board|contest|tasks|lottery";
const widgets = "icebreaker|feedback|plaza|album";
const templates = "hackathon|academic|casual|forum|academy|custom";
const phases =
  "signup|team|build|demo|after|pre|checkin|session|break|icebreak|group|free|talk|panel|expo|during|wrap";
const dictionary = new Set([blocks, widgets, templates].join("|").split("|"));
const literal = (left, choices) => new RegExp("(" + left + ')\\s*"(' + choices + ')"');
const old = literal("\\.kind\\s*===|\\bcase", blocks);
const types = literal("\\b(kind|template|template_id|templateId)\\s*[!=]==|\\bcase", templates);
const expanded = literal(
  "\\b(kind|target|key|panel|requested|section)\\s*[!=]==|\\bcase",
  blocks + "|" + widgets,
);
const phase = literal(
  "\\b(id|phase|phaseId|phase_id|current_phase|currentPhase|activePhase|manualPhase)\\s*[!=]==",
  phases,
);
const cases = literal("\\bcase", phases);
const assigned = literal("\\b(id|current_phase)\\s*:", "after");

function literalValue(node) {
  return node && ts.isStringLiteralLike(node) ? node.text : undefined;
}

function arrayValue(item) {
  if (ts.isCallExpression(item)) {
    const object = item.arguments.find(ts.isObjectLiteralExpression);
    if (object) return arrayValue(object);
  }
  if (ts.isObjectLiteralExpression(item)) {
    const property = item.properties.find((p) =>
      ["id", "kind", "key", "target"].includes(p.name?.text),
    );
    const value = property?.initializer;
    if (value && ts.isCallExpression(value) && value.expression.getText() === "z.literal")
      return literalValue(value.arguments[0]);
    return literalValue(value);
  }
  if (ts.isSpreadElement(item)) {
    const source = item.expression.getText();
    if (["ACTIVITY_KINDS", "ActivityKind.options"].includes(source)) return "schedule";
    if (source === "EventKind.options") return "hackathon";
  }
  return literalValue(item);
}

function entries(node) {
  if (ts.isObjectLiteralExpression(node)) return node.properties.map((item) => item.name?.text);
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(arrayValue);
  if (ts.isUnionTypeNode(node))
    return node.types.filter(ts.isLiteralTypeNode).map((item) => literalValue(item.literal));
  return [];
}

function lens(node) {
  for (let owner = node.parent; owner; owner = owner.parent) {
    if (ts.isTypeAliasDeclaration(owner)) return owner.name.text === "LabLens";
    if (ts.isVariableDeclaration(owner))
      return (
        owner.name.getText() === "LensKind" || owner.type?.getText().includes("Record<LensKind,")
      );
  }
  return false;
}

function lists(tree, add) {
  function visit(node) {
    const names = new Set(entries(node).filter((name) => dictionary.has(name)));
    if (names.size >= 2 && !lens(node))
      add(tree.getLineAndCharacterOfPosition(node.getStart()).line + 1);
    ts.forEachChild(node, visit);
  }
  visit(tree);
}

function bucket() {
  const rows = new Set();
  const files = new Set();
  return {
    add(file, line) {
      rows.add(file + ":" + line);
      files.add(file);
    },
    summary: (paths) => ({
      ...counts(files),
      行数: rows.size,
      ...(paths && { 文件: [...files].sort() }),
    }),
  };
}

function flags(file, line) {
  const block = old.test(line);
  const template = types.test(line);
  const more = expanded.test(line);
  // 旧台账只有这一处 switch 判断的是步骤，其余同名 case 是板块和日程间隙。
  const step =
    phase.test(line) || (file === "services/match/src/layout/slots.ts" && cases.test(line));
  const timing = step || assigned.test(line);
  return [
    block,
    template,
    block || template,
    more,
    more || template,
    step,
    timing,
    more || template || timing,
  ];
}

export function baseline() {
  const names = [
    "原七板块",
    "原六类型",
    "原两项",
    "补小组件和不等",
    "补查加类型",
    "步骤判断",
    "含固定回顾",
    "历史合计",
    "语法树列表",
  ];
  const scores = Object.fromEntries(names.map((name) => [name, bucket()]));
  const prior = new Set();
  const arrays = new Set();

  function observe(file, tree) {
    if (!/\.tsx?$/.test(file) || /^(apps\/devtools\/)|\/testing\.ts$/.test(file)) return;
    tree.text.split("\n").forEach((line, i) => {
      const hits = flags(file, line);
      if (hits.at(-1)) prior.add(file);
      hits.forEach((hit, index) => {
        if (hit) scores[names[index]].add(file, i + 1);
      });
    });
    lists(tree, (line) => {
      scores.语法树列表.add(file, line);
      arrays.add(file);
    });
  }

  function summary(paths) {
    const added = [...arrays].filter((file) => !prior.has(file)).sort();
    const result = Object.fromEntries(names.map((name) => [name, scores[name].summary(paths)]));
    return { ...result, 另增候选: { ...counts(added), ...(paths && { 文件: added }) } };
  }
  return { observe, summary };
}
