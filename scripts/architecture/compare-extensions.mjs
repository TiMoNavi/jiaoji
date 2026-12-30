/**
 * node scripts/architecture/compare-extensions.mjs [改造前 SHA] [改造后 SHA] [--paths]
 * 旧写法的机械命中数含模块自身、领域同名。是否通过以 extension-guard.mjs 的判断为准。
 */
import { baseline } from "./extension-baseline.mjs";
import { snapshot } from "./extension-snapshot.mjs";

const args = process.argv.slice(2);
const list = args.includes("--paths");
const [initial = "00331532", final] = args.filter((arg) => arg !== "--paths");

function summarize(revision) {
  const recorder = baseline();
  snapshot(revision).visit(recorder.observe);
  return recorder.summary(list);
}

console.info(
  JSON.stringify(
    {
      口径: "旧字典按文件去重，行数按同一文件同一行去重。语法树另增候选剔除历史合计中已出现的文件，非违规数。",
      改造前: { 版本: initial, ...summarize(initial) },
      改造后: { 版本: final ?? "当前工作区", ...summarize(final) },
    },
    null,
    2,
  ),
);
