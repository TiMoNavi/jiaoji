/** node scripts/architecture/extension-guard.mjs [提交 SHA]。只按相应版本实际登记的名称检查。 */
import { pathToFileURL } from "node:url";
import { definitions, extensionOwner, counts } from "./extension-scope.mjs";
import { snapshot } from "./extension-snapshot.mjs";
import { inspectNames } from "./extension-names.mjs";
import { supports } from "./extension-domain.mjs";
import { duplicates } from "./extension-duplicates.mjs";

function dereference(value, symbols) {
  for (let i = 0; value?.startsWith("\0") && i < 12; i++) value = symbols.get(value);
  return value;
}

function applicable(rule, symbols, catalog) {
  const { items, owner, min, category } = rule;
  const names = [...new Set(items.map((entry) => dereference(entry, symbols)))];
  if (names.filter((value) => supports(catalog, category, value)).length < min) return [];
  return names.filter((value) => supports(catalog, category, value, owner));
}

function violations(rules, symbols, catalog) {
  const issues = new Map();
  for (const rule of rules) {
    const { file, line, category } = rule;
    const reason = ["step", "stepId", "index", "count"].includes(category)
      ? "固定步骤"
      : "按扩展名处理";
    for (const detail of applicable(rule, symbols, catalog)) {
      issues.set([file, line, detail].join(":"), { file, line, reason, detail });
    }
  }
  return [...issues.values()];
}

export function extensionGuard(catalog = definitions()) {
  if (!catalog) throw new Error("这个快照还没有扩展说明，请使用 compare-extensions.mjs 复算旧口径");
  const rules = [];
  const symbols = new Map();
  const copies = duplicates();
  function observe(file, tree) {
    const owner = extensionOwner(file, catalog);
    copies.observe(file, tree, owner);
    inspectNames(file, tree, symbols, (node, category, entries, min) => {
      const items = entries.filter(
        (entry) => entry?.startsWith("\0") || supports(catalog, category, entry),
      );
      if (items.length < min) return;
      const line = tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;
      rules.push({ file, line, category, items, min, owner });
    });
  }
  function results() {
    return [...violations(rules, symbols, catalog), ...copies.issues];
  }
  function report() {
    const issues = results();
    console.info("扩展规则命中文件数", counts(issues.map((issue) => issue.file)));
    for (const { file, line, reason, detail } of issues) {
      console.error(file + ":" + line + " " + reason + "（" + detail + "）");
    }
    return issues.length === 0;
  }
  return { observe, results, report };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const selected = snapshot(process.argv[2]);
  const guard = extensionGuard(selected.catalog);
  selected.visit(guard.observe);
  if (!guard.report()) process.exitCode = 1;
}
