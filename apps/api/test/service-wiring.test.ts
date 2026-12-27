/**
 * 新增一个服务要接的地方（docs/design/15-extending.md）。漏了哪一处，这里直接说出来，
 * 不用等到部署时才发现。
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrationUnits } from "@jiaoji/db/migrations";
import { SERVICE_ROLES } from "@jiaoji/db/roles";
import { describe, expect, it } from "vitest";
import { SERVICES as ROUTED } from "../../gateway/src/routes";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const SERVICES = readdirSync(join(ROOT, "services"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

const compose = read("infra/compose.yaml");
const ci = read(".github/workflows/ci.yml");

describe.each(SERVICES)("%s 接线完整", (name) => {
  it("有进程入口、compose 服务和镜像检查", () => {
    expect(existsSync(join(ROOT, "services", name, "src", "main.ts"))).toBe(true);
    expect(compose).toMatch(new RegExp(`^  ${name}:$`, "m"));
    expect(compose).toContain(`APP_DIR: services/${name}`);
    expect(ci).toMatch(new RegExp(`build [^\\n]*\\b${name}\\b`));
    expect(ci).toMatch(new RegExp(`for image in [^\\n]*\\b${name}\\b`));
  });

  it("compose 把它的内网地址发给各进程", () => {
    expect(compose).toContain(`  ${name.toUpperCase()}_SERVICE_URL: http://${name}:`);
  });

  // file 只有内部接口，浏览器经板块所在的服务访问它
  it.runIf(name !== "file")("网关能把请求转给它", () => {
    expect(ROUTED).toContain(name);
  });
});

describe.each(SERVICES)("%s 内部接口和数据归属", (name) => {
  const hasTables = existsSync(join(ROOT, "services", name, "src", "db.ts"));
  const main = read(`services/${name}/src/main.ts`);
  const givesTools = /internalHandler\(\s*TOOL_INTERNAL/.test(main);

  // 只对外提供页面接口的服务没有内部路由。
  it.runIf(main.includes("internalHandler("))(
    "对外的内部接口有契约：自己的契约文件，或者通用的工具接口",
    () => {
      const own = existsSync(join(ROOT, "packages/schema/src/internal", `${name}.ts`));
      expect(own || givesTools).toBe(true);
    },
  );

  it.runIf(givesTools)("提供 AI 工具的，对话和助手服务都知道它的地址", () => {
    const list = compose.split("\n").find((line) => line.includes("TOOL_SERVICE_URLS:"));
    expect(list).toContain(`http://${name}:`);
  });

  it.runIf(hasTables)("有自己的迁移和数据库账号", () => {
    expect(migrationUnits().map((unit) => unit.name)).toContain(name);
    expect(SERVICE_ROLES.map((entry) => entry.schema)).toContain(name);
  });
});

describe("迁移按归属分开", () => {
  it("给迁移容器裁剪依赖时保留每个有表服务的迁移", () => {
    const manifest = JSON.parse(read("apps/api/package.json"));
    const packages = { ...manifest.dependencies, ...manifest.devDependencies };
    for (const { schema } of SERVICE_ROLES) {
      const name = JSON.parse(read(`services/${schema}/package.json`)).name;
      expect(packages[name], `迁移镜像缺少 ${schema}，请补 apps/api 的工作区依赖`).toBe(
        "workspace:*",
      );
    }
  });

  it("历史在最前，之后一个归属一份，记录表互不相同", () => {
    const units = migrationUnits();
    expect(units[0]!.name).toBe("history");
    const tables = units.map((unit) => unit.migrationsTable);
    expect(new Set(tables).size).toBe(tables.length);
  });

  it("历史迁移已冻结，新改动不要加在这里", () => {
    const journal = JSON.parse(read("packages/db/migrations/meta/_journal.json")) as {
      entries: { tag: string }[];
    };
    expect(journal.entries.at(-1)!.tag).toBe("0013_service_schemas");
  });
});

it("材料复审沿用正式应用的请求来源，访谈经内部地址核对本人勾选的材料", () => {
  const section = (name: string) =>
    compose.split(new RegExp(`^  ${name}:\\s*$`, "m"))[1]?.split(/^ {2}[a-z-]+:/m)[0];
  expect(section("material")).toMatch(/^ {6}AUTH_PUBLIC_ORIGIN:\s*$/m);
  expect(section("agent")).toContain("<<: *urls");
  expect(compose).toMatch(/^ {2}PROFILE_SERVICE_URL: http:\/\/profile:\d+$/m);
});
