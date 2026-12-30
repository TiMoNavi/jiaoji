import { scan } from "./scan.mjs";
import { serviceReport } from "./services.mjs";
import { libreChatGuard } from "./librechat-guard.mjs";
import { extensionGuard } from "./extension-guard.mjs";
const serviceChecks = serviceReport();
console.info("业务进程及调用", serviceChecks.stats);
if (serviceChecks.errors.length) {
  for (const message of serviceChecks.errors) console.error(message);
  process.exitCode = 1;
}
const labels = {
  file: "文件超过 400 行",
  function: "函数超过 40 行",
  feature: "功能包互相引用",
  network: "前端请求应走 @jiaoji/api-client",
  vendor: "请保留 AffectUI 原件",
};
const extensions = extensionGuard();
const conversations = libreChatGuard();
const rows = scan((file, tree) => {
  extensions.observe(file, tree);
  conversations.observe(file, tree);
});
if (!conversations.report()) process.exitCode = 1;
if (!extensions.report()) process.exitCode = 1;
const issues = rows.flatMap((row) => row.issues);
const errors = issues.filter((issue) => !issue.pinned);
const longest = (items) => items.reduce((best, row) => (row.lines > best.lines ? row : best));
const largest = longest(rows);
const own = longest(rows.filter((row) => !row.pinned));
console.info(`自有代码最大文件 ${own.file}（${own.lines} 行）`);
console.info(`最大文件 ${largest.file}（${largest.lines} 行）`);
for (const rule of ["file", "function", "feature", "network"]) {
  const hits = issues.filter((issue) => issue.rule === rule);
  const units = rule === "network" ? new Set(hits.map((x) => x.file)).size : hits.length;
  console.info(
    `${labels[rule]} ${units}，其中保留的第三方原件 ${hits.filter((x) => x.pinned).length}`,
  );
}
for (const { file, line, rule, detail } of errors) {
  console.error(`${file}:${line} ${labels[rule]}（${detail}）`);
}
if (errors.length) process.exitCode = 1;
