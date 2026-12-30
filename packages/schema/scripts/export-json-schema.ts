/**
 * 把契约导出为 JSON Schema：pnpm schema:export
 * 输出目录 packages/schema/generated/ 纳入版本库；测试会检查它与源码一致。
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { archivedSchemas, exportAllJsonSchemas } from "../src/json-schema";

const outDir = join(dirname(fileURLToPath(import.meta.url)), "..", "generated");
rmSync(outDir, { recursive: true, force: true });
const files = archivedSchemas(exportAllJsonSchemas());
for (const [name, content] of Object.entries(files)) {
  const path = join(outDir, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(content, null, 2) + "\n");
}
console.info(`已导出 ${Object.keys(files).length} 个 JSON Schema 到 ${outDir}`);
