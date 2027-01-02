/**
 * 迁移按归属分开，每一份有自己的记录表，互不排队：
 *
 * 1. `packages/db/migrations`：2026-12-23 之前的全部历史，已冻结，不再往里加；
 * 2. `packages/db/changes`：之后对公共部分（发件箱、去重表、枚举）的改动；
 * 3. `services/<名字>/migrations`：之后对各服务自己表的改动。
 *
 * 新建库时按这个顺序执行。服务之间没有外键，所以各服务之间谁先谁后都可以。
 */
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

export interface MigrationUnit {
  name: string;
  migrationsFolder: string;
  /** 记录表；历史沿用 drizzle 的默认表，已经部署过的库不会重跑 */
  migrationsTable?: string;
}

export function migrationUnits(required: readonly string[] = []): MigrationUnit[] {
  const unit = (name: string, folder: string): MigrationUnit => ({
    name,
    migrationsFolder: `${ROOT}${folder}`,
    migrationsTable: `__migrations_${name}`,
  });
  const services = readdirSync(`${ROOT}services`)
    .filter((name) => existsSync(`${ROOT}services/${name}/migrations/meta/_journal.json`))
    .sort();
  const missing = required.filter((name) => !services.includes(name));
  if (missing.length)
    throw new Error(`缺少服务迁移：${missing.join("、")}。请核对迁移镜像的工作区依赖并重新构建。`);
  return [
    { name: "history", migrationsFolder: `${ROOT}packages/db/migrations` },
    unit("shared", "packages/db/changes"),
    ...services.map((name) => unit(name, `services/${name}/migrations`)),
  ];
}
