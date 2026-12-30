/** 一次读取各份说明。生成的索引不进版本库，产品进程不扫描目录、不执行外部文件。 */
import { checkTemplates } from "./templates.mjs";
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { blocksRoot, readBlocks, readSettings, root } from "./catalog.mjs";
import { readWindow, addAutomationDrafts } from "./isolation.mjs";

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

function catalog(blocks, settings, base) {
  const names = (items) => JSON.stringify(items.map((b) => b.kind));
  const enabled = blocks.filter((b) => b.engine !== "widget");
  const variants = enabled.filter((b) => b.engine !== "native");
  const templates = Object.values(settings.template).sort(
    (a, b) => a.order - b.order || a.id.localeCompare(b.id, "en"),
  );
  const kinds = [...new Set(templates.filter((t) => t.id === t.kind).map((t) => t.kind))];
  const lines = [
    "export const eventKindIds = " + JSON.stringify(kinds) + " as const;",
    "export const templateIds = " + JSON.stringify(templates.map((t) => t.id)) + " as const;",
    "export const activityIds = " + names(enabled) + " as const;",
    "export const nativeIds = " +
      names(enabled.filter((b) => b.engine === "native")) +
      " as const;",
    "export const additionalIds = " + names(variants) + " as const;",
    ...["records", "external", "automation"].map(
      (engine) =>
        "export const " +
        engine +
        "Ids = " +
        names(variants.filter((b) => b.engine === engine)) +
        " as const;",
    ),
    "export const widgetIds = " + names(blocks.filter((b) => b.engine === "widget")) + " as const;",
    object(
      "windowDigests",
      Object.fromEntries(
        blocks
          .filter((b) => b.engine === "external")
          .map((b) => [b.kind, readWindow(join(base, blocksRoot, b.kind), b).digest]),
      ),
    ),
    object("blockData", Object.fromEntries(blocks.map((b) => [b.kind, b]))),
  ];
  for (const [category, items] of Object.entries(settings))
    lines.push(object(category + "Data", items));
  return lines.join("\n");
}

function registry(items) {
  const engines = new Set(items.filter((item) => item.engine !== "native").map((b) => b.engine));
  const imports = [...engines].map((id) => "import make_" + id + ' from "../../' + id + '";');
  const fields = items.map(({ kind, engine }, i) => {
    if (engine === "native")
      imports.push("import item" + i + ' from "../../modules/' + kind + '";');
    const name = JSON.stringify(kind);
    const entry = engine === "native" ? "item" + i : "make_" + engine + "(" + name + ")";
    return name + ": " + entry + ",";
  });
  return [...imports, "export const implementations = {", ...fields, "};"].join("\n");
}

function moduleTypes(blocks) {
  const exports = blocks.map(({ kind }) => 'export * from "../../modules/' + kind + '/model";');
  const variants = blocks.map(({ kind }) => {
    const prefix = kind[0].toUpperCase() + kind.slice(1);
    const source = 'import("../../modules/' + kind + '/model").' + prefix;
    return (
      "  | { kind: " +
      JSON.stringify(kind) +
      "; config: " +
      source +
      "Config; data: " +
      source +
      "Data }"
    );
  });
  return [...exports, "export type NativeView =", ...variants, ";"].join("\n");
}

function homeFields(blocks) {
  const imports = [
    'import { z } from "zod";',
    'import { moduleStatus } from "../../internal/module-status";',
  ];
  const rows = blocks.map(({ kind, engine }, i) => {
    if (engine === "native")
      imports.push("import fields" + i + ' from "../../modules/' + kind + '/home";');
    const fields = engine === "native" ? "...fields" + i : "icon:BlockIcon.optional()";
    return "moduleStatus.extend({kind:z.literal(" + JSON.stringify(kind) + ")," + fields + "}),";
  });
  if (blocks.some((b) => b.engine !== "native"))
    imports.push('import { BlockIcon } from "../../records";');
  return [...imports, "export const homeFields = [", ...rows, "] as const;"].join("\n");
}

function optionalRegistry(base, pkg, folder, file, blocks, name) {
  const selected = blocks.filter(({ kind }) => {
    const path = join(base, pkg, "src", folder, kind, file);
    return (
      existsSync(path) &&
      /export\s+(?:default\b|\{[^}]*\bas default\b)/.test(readFileSync(path, "utf8"))
    );
  });
  const imports = selected.map(
    ({ kind }, i) =>
      "import entry" +
      i +
      ' from "../../' +
      folder +
      "/" +
      kind +
      "/" +
      file.replace(/\.tsx?$/, "") +
      '";',
  );
  const rows = selected.map(({ kind }, i) => JSON.stringify(kind) + ":entry" + i + ",");
  return [...imports, "export const " + name + " = {", ...rows, "} as const;"].join("\n");
}

function adapters(base, target, blocks, native) {
  emit(
    target,
    schema,
    "reviews",
    optionalRegistry(base, schema, "modules", "review.ts", native, "reviewers"),
  );
  const firstParty = blocks.filter((b) => b.engine === "native" || b.engine === "widget");
  for (const [pkg, path, file] of [
    ["apps/api", "home/modules", "index.ts"],
    [activity, "cards/modules", "index.ts"],
    ["packages/features/event", "member/modules", "index.tsx"],
  ]) {
    emit(
      target,
      pkg,
      "entrances",
      optionalRegistry(base, pkg, path, file, firstParty, "entrances"),
    );
  }
  emit(
    target,
    activity,
    "assistant",
    optionalRegistry(base, activity, "modules", "assistant.ts", native, "assistantReaders"),
  );
  if (!existsSync(join(target, schema, "package.json"))) return;
  const rows = blocks.map(({ kind, ai }) => ({
    kind,
    ai: ai.map(({ capability, tool, audience, defaultEnabled }) => ({
      capability,
      tool,
      audience,
      defaultEnabled,
    })),
  }));
  const dest = join(target, schema, "src/generated/extensions/assistant-tools.json");
  const body = JSON.stringify({ blocks: rows }, null, 2) + "\n";
  if (!existsSync(dest) || readFileSync(dest, "utf8") !== body) writeFileSync(dest, body);
}

function pages(blocks) {
  const source = (b) => "../../" + (b.engine === "native" ? "modules/" + b.kind : b.engine);
  const paths = [...new Set(blocks.map(source))];
  return [
    ...paths.map((path, i) => "import view" + i + ' from "' + path + '/view";'),
    "export const displays = {",
    ...blocks.map((b) => JSON.stringify(b.kind) + ": view" + paths.indexOf(source(b)) + ","),
    "};",
    "export const pages = {",
    ...blocks.map((b) => JSON.stringify(b.kind) + ': () => import("' + source(b) + '"),'),
    "};",
  ].join("\n");
}

export function generate(base = root, target = base) {
  const blocks = readBlocks(base);
  const settings = readSettings(base);
  addAutomationDrafts(blocks, settings.draft);
  checkTemplates(settings.template, blocks);
  if (Object.values(settings.template).filter((t) => t.default === true).length !== 1)
    throw new Error("应有且仅有一份默认活动类型");
  const enabled = blocks.filter((b) => b.engine !== "widget");
  const native = blocks.filter((b) => b.engine === "native");
  if (!native.length) throw new Error("找不到内置板块，请在完整的源码目录运行");
  emit(target, schema, "catalog", catalog(blocks, settings, base));
  emit(target, schema, "forms", moduleTypes(native));
  emit(target, schema, "home", homeFields(enabled));
  emit(target, activity, "registry", registry(enabled));
  adapters(base, target, blocks, native);
  if (existsSync(join(target, web, "package.json"))) {
    for (const { kind } of native) {
      for (const file of ["index.tsx", "view.ts"]) {
        if (!existsSync(join(base, web, "src/modules", kind, file)))
          throw new Error(kind + " 缺少页面 " + file);
      }
    }
    emit(target, web, "pages", pages(enabled));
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
