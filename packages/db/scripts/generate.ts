/**
 * 按归属生成迁移。
 *
 *   pnpm db:generate <服务名|shared> [--name 说明]   改完表结构后生成这一份的迁移
 *   pnpm db:check                                    表结构和迁移对不上就失败（CI 用）
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("..", import.meta.url));
// 不经过 pnpm 的 shell 包装脚本，Windows 和 Linux 都由当前 Node 运行同一份 CLI。
const drizzleKit = fileURLToPath(new URL("./bin.cjs", import.meta.resolve("drizzle-kit")));
const services = readdirSync(`${here}../../services`).filter((name) =>
  existsSync(`${here}../../services/${name}/src/db.ts`),
);
const units: Record<string, { schema: string; out: string }> = {
  shared: { schema: "src/shared.ts", out: "changes" },
  ...Object.fromEntries(
    services.map((name) => [
      name,
      { schema: `../../services/${name}/src/db.ts`, out: `../../services/${name}/migrations` },
    ]),
  ),
};

function generate(name: string, extra: string[]) {
  const { schema, out } = units[name]!;
  const args = ["generate", "--dialect", "postgresql", "--schema", schema, "--out", out, ...extra];
  const result = spawnSync(process.execPath, [drizzleKit, ...args], {
    cwd: here,
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.error) throw result.error;
  const output = `${result.stdout}${result.stderr}`;
  process.stdout.write(`[${name}] ${output}`);
  if (result.status !== 0) process.exit(result.status ?? 1);
  return output;
}

const [target, ...rest] = process.argv.slice(2).filter((arg) => arg !== "--");
if (target === "--check") {
  const stale = Object.keys(units).filter(
    (name) => !generate(name, []).includes("No schema changes"),
  );
  if (stale.length) {
    console.error(
      `表结构改了但没生成迁移：${stale.join("、")}。跑 pnpm db:generate <名字> 后提交。`,
    );
    process.exit(1);
  }
} else if (target && units[target]) {
  generate(target, rest);
} else {
  console.error(`用法：pnpm db:generate <${Object.keys(units).join("|")}>`);
  process.exit(1);
}
