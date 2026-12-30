import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectDraft } from "./draft.mjs";
import { inspectPoster } from "./poster.mjs";
import { inspectBlock, inspectKey } from "./validate.mjs";

// 迁移前已开启的只读授权。只在装配时校验旧权限，不参与发现、排序或分派。
const grants = JSON.parse(readFileSync(new URL("./legacy-grants.json", import.meta.url), "utf8"));
function matchesGrant(block, access) {
  return (
    block.engine === "native" &&
    grants.some(
      ({ source, ...scope }) =>
        source === block.kind && Object.entries(scope).every(([key, v]) => access[key] === v),
    )
  );
}

export const root = fileURLToPath(new URL("../../", import.meta.url));
export const blocksRoot = "services/activity/src/modules";
export const settingsRoot = "packages/schema/extensions";

function sources(base) {
  if (!existsSync(base)) return [];
  return readdirSync(base, { withFileTypes: true })
    .filter((file) => file.isDirectory() && !file.name.startsWith("."))
    .map((entry) => entry.name)
    .sort();
}

function parse(directory, file) {
  const path = join(directory, file);
  const text = readFileSync(path, "utf8");
  if (Buffer.byteLength(text) > 131072) throw new Error(path + " 的说明超过 128 KB");
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(path + " 不是有效的 JSON 说明");
  }
}

/** 报表名也是下载请求的键。留出同场多实例的编号和报名专用表名。 */
export function validateReports(blocks) {
  const seen = new Set(["报名名单", "报名表"]);
  function register(title, columns, id) {
    if (title.trim() !== title || / [1-9]\d*$/u.test(title) || seen.has(title)) {
      throw new Error(id + " 与已有报表或系统保留名称重名 " + title);
    }
    if (
      !columns.length ||
      columns.some((field) => field.trim() !== field) ||
      new Set(columns).size !== columns.length
    )
      throw new Error(id + " 的报表需要不同的有效列名");
    seen.add(title);
  }
  for (const block of blocks) {
    if (block.columns.length) register(block.title, block.columns, block.kind);
    if (block.reportSummary) {
      if (!block.columns.length) throw new Error(block.kind + " 缺少明细列");
      register(block.reportSummary.title, block.reportSummary.columns, block.kind);
    }
  }
}

function checkPlatformAccess(block, access) {
  const { capability, tool } = access;
  if (tool === "activity.organizer" || capability === "activity.organizer")
    throw new Error(block.kind + " 不能覆盖主办方工具");
  if (capability.startsWith("people.") && !matchesGrant(block, access))
    throw new Error(block.kind + " 不能借用找人能力");
  if (
    !matchesGrant(block, access) &&
    grants.some((g) => g.capability === capability || g.tool === tool)
  )
    throw new Error(block.kind + " 不能借用已开放的工具");
}

/** 多个板块可共同提供一个查询，但声明不得互相放宽权限或借用其他工具。 */
export function validateToolSources(blocks) {
  const declarations = new Map();
  const providers = new Map();
  for (const block of blocks)
    for (const access of block.ai) {
      const { capability, tool, read, audience, label, description, order } = access;
      if (block.engine !== "native" && access.defaultEnabled)
        throw new Error(block.kind + " 新增能力必须默认关闭");
      if (block.engine === "external" || block.engine === "widget")
        throw new Error(block.kind + " 不能向助手提供工具");
      if (block.engine !== "native" && block.ai.length > 1)
        throw new Error(block.kind + " 不能覆盖已有工具");
      const signature = JSON.stringify([
        read,
        audience,
        label,
        description,
        order,
        access.defaultEnabled,
      ]);
      if (declarations.has(capability) && declarations.get(capability) !== signature)
        throw new Error(block.kind + " 助手能力范围不一致 " + capability);
      if (providers.has(tool) && (!access.defaultEnabled || block.engine !== "native"))
        throw new Error(block.kind + " 不能借用其他能力的工具 " + tool);
      if (providers.has(tool) && providers.get(tool) !== capability)
        throw new Error(block.kind + " 重复借用其他能力的工具 " + tool);
      if (block.engine !== "native" && (tool !== "activity." + block.kind || capability !== tool))
        throw new Error(block.kind + " 不能借用其他能力");
      if (access.defaultEnabled && !matchesGrant(block, access))
        throw new Error(block.kind + " 新增的助手授权必须默认关闭");
      checkPlatformAccess(block, access);
      declarations.set(capability, signature);
      providers.set(tool, capability);
    }
}

export function validateWidgetLinks(blocks) {
  const widgets = blocks.filter((b) => b.engine === "widget");
  const byKey = new Map(widgets.map((w) => [w.kind, w]));
  for (const flag of ["posting", "photos"]) {
    const providers = widgets.filter((w) => w.integration?.[flag]);
    if (providers.length !== 1) throw new Error("原有发帖和图片功能均须指定唯一来源");
  }
  const ids = new Set();
  for (const item of widgets) {
    const setup = item.integration;
    if (
      !setup ||
      typeof setup.legacyId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
        setup.legacyId,
      ) ||
      ids.has(setup.legacyId)
    )
      throw new Error(item.kind + " 缺少独立的原入口编号");
    ids.add(setup.legacyId);
    if (
      !["always", "linked", "guide"].includes(setup.initial) ||
      (setup.posting !== undefined && typeof setup.posting !== "boolean") ||
      (setup.photos !== undefined &&
        (setup.photos !== true || !byKey.get(setup.dependsOn)?.integration?.posting)) ||
      Object.keys(setup).some(
        (k) => !["initial", "legacyId", "posting", "photos", "dependsOn"].includes(k),
      )
    )
      throw new Error(item.kind + " 小组件入口设置有误");
    const seen = new Set([item.kind]);
    let source = setup.dependsOn;
    while (source !== undefined) {
      if (!byKey.has(source) || seen.has(source))
        throw new Error(item.kind + " 小组件来源缺失或循环");
      seen.add(source);
      source = byKey.get(source).integration?.dependsOn;
    }
  }
}

export function readBlocks(base = root) {
  const blocks = join(base, blocksRoot);
  const result = sources(blocks).map((kind) => {
    inspectKey(kind);
    const directory = join(blocks, kind);
    const block = parse(directory, "block.json");
    inspectBlock(block, kind);
    if (block.engine === "native" && !existsSync(join(directory, "index.ts")))
      throw new Error(kind + " 缺少活动服务的 index.ts");
    return block;
  });
  validateWidgetLinks(result);
  validateReports(result);
  validateToolSources(result);
  return result.sort((a, b) => a.order - b.order || a.kind.localeCompare(b.kind, "en"));
}

export function readSettings(base = root) {
  const records = { template: {}, poster: {}, draft: {} };
  const dir = join(base, settingsRoot);
  for (const id of sources(dir)) {
    inspectKey(id);
    const folder = join(dir, id);
    let count = 0;
    for (const [name, items] of Object.entries(records)) {
      const file = name + ".json";
      if (!existsSync(join(folder, file))) continue;
      const item = parse(folder, file);
      if (!item || typeof item !== "object" || Array.isArray(item) || item.id !== id)
        throw new Error(id + "/" + file + " 的 id 应与目录名相同");
      if (name === "poster") inspectPoster(item);
      if (name === "draft") inspectDraft(item);
      items[id] = item;
      count++;
    }
    if (!count) throw new Error(id + " 缺少 template.json、poster.json 或 draft.json");
  }
  return records;
}
