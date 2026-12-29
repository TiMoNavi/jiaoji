/** 一次读取各份说明。生成的索引不进版本库，产品进程不扫描目录、不执行外部文件。 */
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readBlocks, readSettings, root } from "./catalog.mjs";

const schema = "packages/schema";
const activity = "services/activity";
const web = "packages/features/activities";
const header = "// 由 pnpm extensions:sync 生成，请修改来源文件夹。\n";

function emit(target, pkg, name, source) {
  if (!existsSync(join(target, pkg, "package.json"))) return;
  const file = join(target, pkg, "src/generated/extensions", name + ".ts");
  const content = header + source + "\n";
  if (existsSync(file) && readFileSync(file, "utf8") === content) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function object(name, items) {
  return (
    "export const " +
    name +
    " = {\n" +
    Object.entries(items)
      .map(([id, item]) => JSON.stringify(id) + ": " + JSON.stringify(item) + ",")
      .join("\n") +
    "\n} as const;"
  );
}

function catalog(blocks, settings) {
  const names = (items) => JSON.stringify(items.map((b) => b.kind));
  const enabled = blocks.filter((b) => b.engine !== "widget");
  const variants = enabled.filter((b) => b.engine !== "native");
  const lines = [
    "export const activityIds = " + names(enabled) + " as const;",
    "export const nativeIds = " +
      names(enabled.filter((b) => b.engine === "native")) +
      " as const;",
    "export const additionalIds = " + names(variants) + " as const;",
    "export const widgetIds = " + names(blocks.filter((b) => b.engine === "widget")) + " as const;",
    object("blockData", Object.fromEntries(blocks.map((b) => [b.kind, b]))),
  ];
  for (const [category, items] of Object.entries(settings))
    lines.push(object(category + "Data", items));
  return lines.join("\n");
}

function registry(items) {
  const names = items.map((b, i) => "import item" + i + ' from "../../modules/' + b.kind + '";');
  const fields = items.map((b, i) => JSON.stringify(b.kind) + ": item" + i + ",");
  return [...names, "export const implementations = {", ...fields, "};"].join("\n");
}

function pages(blocks) {
  return [
    ...blocks.map((b, i) => "import view" + i + ' from "../../modules/' + b.kind + '/view";'),
    "export const displays = {",
    ...blocks.map((b, i) => JSON.stringify(b.kind) + ": view" + i + ","),
    "};",
    "export const pages = {",
    ...blocks.map(
      (b) => JSON.stringify(b.kind) + ': () => import("../../modules/' + b.kind + '"),',
    ),
    "};",
  ].join("\n");
}

export function generate(base = root, target = base) {
  const blocks = readBlocks(base);
  const settings = readSettings(base);
  const native = blocks.filter((b) => b.engine === "native");
  if (!native.length) throw new Error("找不到内置板块，请在完整的源码目录运行");
  emit(target, schema, "catalog", catalog(blocks, settings));
  emit(target, activity, "registry", registry(native));
  if (existsSync(join(target, web, "package.json"))) {
    for (const { kind } of native) {
      for (const file of ["index.tsx", "view.ts"]) {
        if (!existsSync(join(base, web, "src/modules", kind, file)))
          throw new Error(kind + " 缺少页面 " + file);
      }
    }
    emit(target, web, "pages", pages(native));
  }
  return {
    blocks: blocks.length,
    settings: Object.values(settings).map((m) => Object.keys(m).length),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = process.argv[2];
  if (output && output !== "--docker") throw new Error("只允许在本机或镜像构建目录生成");
  const summary = generate(root, output ? join(root, "out/full") : root);
  console.info("扩展目录已同步", summary);
}
