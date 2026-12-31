import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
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

// 用 tsx 已安装的打包器把两份源码和依赖一起交给浏览器，不手抄尺寸、校验或图片请求。
async function browserExporters() {
  const { build } = createRequire(import.meta.resolve("tsx"))("esbuild");
  const { outputFiles } = await build({
    stdin: {
      contents: [
        original(eventFolder + "poster-dialog.tsx"),
        'import { toPng as currentToPng } from "./src/poster/download.ts";',
        "window.exportOriginal = toPng;",
        "window.exportCurrent = currentToPng;",
      ].join("\n"),
      resolveDir: fileURLToPath(webKit),
      sourcefile: "poster-dialog.tsx",
      loader: "tsx",
    },
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    target: "es2022",
  });
  return outputFiles[0].text;
}

export async function posterSources() {
  const current = await tsImport(new URL(eventFolder + "poster.tsx", root).href, {
    parentURL: import.meta.url,
    tsconfig: fileURLToPath(new URL("tsconfig.json", webKit)),
  });
  return {
    original: originalPoster(),
    current: current.Poster,
    exporters: await browserExporters(),
  };
}
