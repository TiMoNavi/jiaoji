import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import * as jsxRuntime from "react/jsx-runtime";
import { tsImport } from "tsx/esm/api";
import ts from "typescript";

const root = new URL("../../../../../", import.meta.url);
const webKit = new URL("packages/web-kit/", root);
const eventFolder = "packages/features/event/src/";
export const baseline = "00331532afc8e406b3ca1424943224691f78bc50";

// 只取停点 3 已通过的本地对象，浅克隆缺少基线时直接失败。
function original(path) {
  const args = [
    "--no-replace-objects",
    "--no-lazy-fetch",
    "cat-file",
    "blob",
    baseline + ":" + path,
  ];
  return execFileSync("git", args, { cwd: root, encoding: "utf8", timeout: 5000 });
}

function compileModule(path, dependencies) {
  const { outputText } = ts.transpileModule(original(path), {
    fileName: path,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });
  const exports = {};
  function load(name) {
    if (name === "react/jsx-runtime") return jsxRuntime;
    assert(Object.hasOwn(dependencies, name), "旧海报使用了未列出的依赖");
    return dependencies[name];
  }
  runInNewContext(
    outputText,
    { exports, require: load },
    {
      filename: path,
      timeout: 2000,
      contextCodeGeneration: { strings: false, wasm: false },
    },
  );
  return exports;
}

// 旧版的排版、插画和时间格式也从旧提交取。两边使用同一份 React 和二维码依赖。
function originalPoster() {
  const requireFromKit = createRequire(new URL("package.json", webKit));
  return compileModule(eventFolder + "poster.tsx", {
    "qrcode-generator": requireFromKit("qrcode-generator"),
    "@jiaoji/web-kit/event/format": compileModule("packages/web-kit/src/event/format.ts", {}),
    "./text-layout": compileModule(eventFolder + "text-layout.ts", {}),
    "./poster-art": compileModule(eventFolder + "poster-art.tsx", {}),
  }).Poster;
}

// 只抽取各自弹窗实际使用的私有导出函数和尺寸，避免依赖注释或声明顺序。
function pngFunction(source) {
  const tree = ts.createSourceFile("poster-dialog.tsx", source, ts.ScriptTarget.Latest, true);
  const declarations = tree.statements.filter((node) => {
    if (ts.isFunctionDeclaration(node)) return node.name?.text === "toPng";
    if (!ts.isVariableStatement(node)) return false;
    const [entry] = node.declarationList.declarations;
    return (
      node.declarationList.declarations.length === 1 &&
      ["WIDTH", "HEIGHT"].includes(entry.name.getText(tree))
    );
  });
  assert.equal(declarations.length, 3, "请核对海报导出函数 toPng 和 WIDTH、HEIGHT 的定义");
  const code = declarations.map((node) => node.getText(tree)).join("\n");
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  });
  return "(() => {\n" + outputText + "\nreturn toPng;\n})()";
}

export async function posterSources() {
  const current = await tsImport(new URL(eventFolder + "poster.tsx", root).href, {
    parentURL: import.meta.url,
    tsconfig: fileURLToPath(new URL("tsconfig.json", webKit)),
  });
  const before = pngFunction(original(eventFolder + "poster-dialog.tsx"));
  const after = pngFunction(readFileSync(new URL("src/poster/poster-dialog.tsx", webKit), "utf8"));
  return {
    original: originalPoster(),
    current: current.Poster,
    exporters: "window.exportOriginal = " + before + ";\nwindow.exportCurrent = " + after + ";",
  };
}
