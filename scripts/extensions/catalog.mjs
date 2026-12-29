import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectBlock, inspectKey } from "./validate.mjs";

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
      items[id] = item;
      count++;
    }
    if (!count) throw new Error(id + " 缺少 template.json、poster.json 或 draft.json");
  }
  return records;
}
