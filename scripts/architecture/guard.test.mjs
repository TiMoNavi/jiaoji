import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { analyze } from "./scan.mjs";

const page = "packages/features/event/src/form.tsx";
const rules = (text, file = page) =>
  analyze(file, text)
    .issues.filter((issue) => !issue.pinned)
    .map((issue) => issue.rule);

test("400 行文件可用，增加一行即失败", () => {
  const file = Array.from({ length: 400 }, (_, i) => `const n${i}=1;`).join("\n");
  assert.deepEqual(rules(file), []);
  assert.deepEqual(rules(file + "\nexport {}"), ["file"]);
});
test("按语法树数起止行，40 行允许，多一行失败，两种换行相同", () => {
  for (const ending of ["\n", "\r\n"]) {
    const block = (n) => ["const run=()=>{", ...Array(n - 2).fill("//"), "};"].join(ending);
    assert.deepEqual(rules(block(40)), []);
    assert.deepEqual(rules(block(41)), ["function"]);
  }
});
test("方法、匿名参数、嵌套函数都要数", () => {
  const file = "class C { render(){ map(function(){\n" + "//\n".repeat(39) + "}) } }";
  assert.deepEqual(rules(file), ["function", "function"]);
});
test("跨包引入、导出、类型和延后加载都失败", () => {
  for (const line of [
    'import {a} from "@jiaoji/feature-profile";',
    'export * from "../../profile/src";',
    'import type {P} from "@jiaoji/feature-profile/types";',
    'type P=import("../../profile/src/p").Person;',
    'const p=import("@jiaoji/feature-profile");',
    'const p=require("@jiaoji/feature-profile");',
    'import p=require("@jiaoji/feature-profile");',
  ])
    assert.deepEqual(rules(line), ["feature"], line);
});
test("包清单也不能提前接入另一个功能", () => {
  const text = JSON.stringify({ dependencies: { "@jiaoji/feature-profile": "workspace:*" } });
  assert.deepEqual(rules(text, "packages/features/event/package.json"), ["feature"]);
});
test("应用可以装配功能包，包内调用和共用组件可以保留", () => {
  assert.deepEqual(rules('import "@jiaoji/feature-profile";', "apps/app/app/page.tsx"), []);
  assert.deepEqual(
    rules('export * from "./field"; import "@jiaoji/web-kit"; import "@jiaoji/api-client"'),
    [],
  );
});
test("页面、预览、共享组件均不能直连，字符串和注释不误判", () => {
  for (const file of [
    page,
    "apps/devtools/app/(dev)/dev/preview.tsx",
    "apps/site/app/page.tsx",
    "packages/web-kit/src/flow.ts",
  ]) {
    for (const source of [
      'fetch("/")',
      'window.fetch("/")',
      'globalThis["fetch"]("/")',
      "const send=fetch;",
      "const {fetch:send}=window;",
      "new XMLHttpRequest()",
      'new WebSocket("/")',
      'new EventSource("/")',
      'navigator.sendBeacon("/")',
      'import axios from "axios"',
    ]) {
      assert.deepEqual(rules(source, file), ["network"], source);
    }
    assert.deepEqual(rules('const a="fetch()"; // new XMLHttpRequest()', file), []);
  }
});
test("只约束前端直接请求，客户端和后端照常工作", () => {
  for (const path of [
    "packages/api-client/src/transport.ts",
    "services/event/src/read.ts",
    "apps/api/src/app.ts",
  ])
    assert.deepEqual(rules("fetch(url)", path), []);
});
test("只有逐字保留的组件允许超长，更名、改写、同名新文件不例外", () => {
  const file = "packages/web-kit/src/components/aui/chat-composer-clean.tsx";
  const text = readFileSync(file, "utf8");
  assert.deepEqual(rules(text, file), []);
  assert.ok(rules(text + "// modified\n", file).includes("vendor"));
  assert.ok(rules(text, "packages/ui/vendor/aui/new-clean.tsx").includes("file"));
});

test("函数引用也不能传给另一层后绕开出口", () => {
  for (const item of [
    '(fetch as typeof fetch)("/")',
    "const sdk={fetch};",
    "let next;next=fetch;",
    "run(fetch);",
    'navigator["sendBeacon"]("/")',
  ]) {
    assert.deepEqual(rules(item), ["network"], item);
  }
  assert.deepEqual(rules("repository.fetch(); type Get = typeof fetch;"), []);
});
