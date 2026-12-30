/**
 * node scripts/architecture/compare-extensions.mjs [改造前 SHA] [改造后 SHA] [--paths] [--rules]
 * 旧写法的机械命中数含模块自身、领域同名。是否通过以 extension-guard.mjs 的判断为准。
 */
import { baseline } from "./extension-baseline.mjs";
import { extensionGuard } from "./extension-guard.mjs";
import { counts } from "./extension-scope.mjs";
import { snapshot } from "./extension-snapshot.mjs";

const args = process.argv.slice(2);
const list = args.includes("--paths");
const [initial = "00331532", final] = args.filter((arg) => !["--paths", "--rules"].includes(arg));
const target = snapshot(final);
const rules = args.includes("--rules");
if (rules && !target.catalog) throw new Error("改造后版本需要有扩展说明");

// 旧代码没有目录。两次都用改造后同一份名字表、目录归属和语法规则。
function sameRules(guard) {
  const issues = guard.results();
  const files = [...new Set(issues.map((item) => item.file))].sort();
  return { ...counts(files), 命中项: issues.length, ...(list && { 文件: files }) };
}

function summarize(source) {
  const recorder = baseline();
  const guard = rules && extensionGuard(target.catalog);
  source.visit((file, tree) => {
    recorder.observe(file, tree);
    if (guard) guard.observe(file, tree);
  });
  return { ...recorder.summary(list), ...(guard && { 同一规则: sameRules(guard) }) };
}

console.info(
  JSON.stringify(
    {
      口径: "旧字典按文件去重，行数按同一文件同一行去重。语法树另增候选剔除历史合计中已出现的文件，非违规数。",
      改造前: { 版本: initial, ...summarize(snapshot(initial)) },
      改造后: { 版本: final ?? "当前工作区", ...summarize(target) },
    },
    null,
    2,
  ),
);
