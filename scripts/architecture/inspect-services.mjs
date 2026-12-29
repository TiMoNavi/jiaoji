/** 模块只引用本组公开入口。把 type import、重导出和动态导入都算在内。 */
import ts from "typescript";
import { posix } from "node:path";
import { modulePath } from "./boundaries.mjs";
import { SERVICE_GROUPS, moduleHost } from "../service-hosts.mjs";
export const modules = Object.values(SERVICE_GROUPS).flat();
const entrypoints = ["api", "gateway"];
const databases = new Set(["@jiaoji/db", "pg", "postgres", "drizzle-orm", "@electric-sql/pglite"]);
const unit = (file) => /^(?:apps\/(api|gateway)|services\/([\w-]+))\/src\//.exec(file);
const folder = (file) => unit(file)?.slice(1).find(Boolean);
const group = (m) => (entrypoints.includes(m) ? "api" : moduleHost(m));
const publicEntry = /^@jiaoji\/([\w-]+)(?:\/(public|compose))?$/;
function importEdge(file, spec, info) {
  const { name, errors, uses } = info;
  const src = posix.dirname(file);
  if (spec.startsWith(".")) {
    if (!posix.join(src, spec).startsWith(file.split("/src/")[0] + "/src/"))
      errors.push("相对引用越界 " + spec);
    return;
  }
  if (group(name) === "api" && [...databases].some((p) => spec === p || spec.startsWith(p + "/")))
    errors.push("入口连接数据库 " + spec);
  const pkg = spec.match(/^@jiaoji\/([\w-]+)/)?.[1];
  if (!pkg || (!modules.includes(pkg) && !entrypoints.includes(pkg)) || pkg === name) return;
  uses.add(pkg);
  if (group(name) !== group(pkg)) errors.push("跨进程引用 " + spec);
  if (!publicEntry.test(spec)) errors.push("读取非公开模块 " + spec);
}
function textChecks(text, info) {
  const { name, errors } = info;
  for (const [, raw] of text.matchAll(
    /\b(?:from|join|insert\s+into|update|delete\s+from|table|references|truncate)\s+(?:only\s+)?"?(\w+)"?\s*\./gi,
  )) {
    const schema = raw.toLowerCase();
    if (modules.includes(schema) && name !== schema) errors.push("跨模块读表 " + schema);
  }
  for (const [, key] of text.matchAll(/\b([A-Z]+)_SERVICE_URL\b/g))
    info.urls.add(key.toLowerCase());
  if (/\bTOOL_SERVICE_URLS\b/.test(text)) info.tools = true;
  if (/\bLIBRECHAT_(?:URL|API_KEY)\b/.test(text) && group(name) !== "agent")
    errors.push("越权连接 LibreChat");
  if (group(name) === "api" && /\bDATABASE_URL\b/.test(text)) errors.push("入口包含数据库配置");
}
function callEdge(node, info, tree) {
  const call = node.expression.getText(tree);
  const name = node.arguments[0];
  if (call === "pgSchema" && name?.text !== info.name) info.errors.push("表归属错误 " + name?.text);
  if (!info.clients.has(call)) return;
  if (!name || !ts.isStringLiteralLike(name)) {
    if (info.name !== "api" || call !== "internalClient" || name?.getText(tree) !== "name")
      info.errors.push("隐式服务目标 " + call);
    return;
  }
  info.calls.add(name.text);
}
export function inspect(file, source) {
  const name = folder(file);
  if (!name) throw new Error("路径缺模块名 " + file);
  const info = {
    name,
    uses: new Set(),
    calls: new Set(),
    urls: new Set(),
    clients: new Set(["internalClient"]),
    errors: [],
    tools: false,
  };
  if (name === "api") info.clients.add("client");
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  function visit(node) {
    const spec = modulePath(node);
    if (spec) importEdge(file, spec, info);
    if (ts.isImportSpecifier(node) && node.propertyName?.text === "internalClient")
      info.clients.add(node.name.text);
    if (ts.isCallExpression(node)) callEdge(node, info, tree);
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isIdentifier(node))
      textChecks(node.text, info);
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return info;
}
