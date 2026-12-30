import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";
import ts from "typescript";
import { checkBoundary, feature } from "./boundaries.mjs";

const vendor = JSON.parse(readFileSync(new URL("./vendor.json", import.meta.url), "utf8"));
const skip = new Set([
  "node_modules",
  "coverage",
  "dist",
  "migrations",
  "changes",
  "generated",
  "test",
  "tests",
  "__snapshots__",
  "fixtures",
]);

export function* sources(folder) {
  for (const item of readdirSync(folder, { withFileTypes: true })) {
    if (item.name.startsWith(".") || skip.has(item.name)) continue;
    const file = posix.join(folder, item.name);
    if (item.isDirectory()) yield* sources(file);
    if (!item.isFile()) continue;
    if (item.name === "package.json" && feature(file)) yield file;
    if (/\.[cm]?[jt]sx?$/.test(item.name) && !/\.(test|spec)\.|\.d\.[cm]?ts$/.test(item.name))
      yield file;
  }
}

function packageIssues(file, text) {
  const manifest = JSON.parse(text);
  const deps = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
  return deps
    .flatMap((key) => Object.keys(manifest[key] ?? {}))
    .filter((name) => {
      const target = feature(name);
      return target && target !== feature(file);
    })
    .map((name) => ({ file, line: 1, rule: "feature", detail: name }));
}

function inspect(tree, file, pinned) {
  const issues = [];
  const line = (offset) => tree.getLineAndCharacterOfPosition(offset).line + 1;
  function visit(node) {
    const at = () => line(node.getStart(tree));
    if (ts.isFunctionLike(node) && node.body) {
      const length = line(node.getEnd()) - at() + 1;
      if (length > 40) issues.push({ file, line: at(), rule: "function", detail: length, pinned });
    }
    checkBoundary(file, node, (rule, detail) => issues.push({ file, line: at(), rule, detail }));
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return issues;
}

export function analyze(file, source, observe) {
  const text = source.replaceAll("\r\n", "\n");
  if (file.endsWith("package.json")) return { file, lines: 0, issues: packageIssues(file, text) };
  const lines = text.trimEnd().split("\n").length;
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  observe?.(file, tree);
  const pinned = !!vendor[file] && createHash("sha256").update(text).digest("hex") === vendor[file];
  const issues = inspect(tree, file, pinned);
  if (vendor[file] && !pinned)
    issues.push({ file, line: 1, rule: "vendor", detail: "第三方原件已改变" });
  if (lines > 400) issues.push({ file, line: 1, rule: "file", detail: lines, pinned });
  return { file, lines, issues, pinned };
}

export function scan(observe) {
  const results = [];
  for (const folder of ["apps", "packages", "services"]) {
    for (const file of sources(folder))
      results.push(analyze(file, readFileSync(file, "utf8"), observe));
  }
  return results;
}
