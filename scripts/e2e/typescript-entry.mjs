import { resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

// 各服务用 ".../src/main.ts" 后缀识别直接启动。把脚本恢复到 argv[1]，统一路径分隔符。
process.argv.splice(1, 1);
const entry = resolve(process.argv[1]);
process.argv[1] = entry.split(sep).join("/");
await import(pathToFileURL(entry).href);
