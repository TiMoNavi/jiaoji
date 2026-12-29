/**
 * 新增一个服务要接的地方（docs/design/15-extending.md）。漏了哪一处，这里直接说出来，
 * 不用等到部署时才发现。
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrationUnits } from "@jiaoji/db/migrations";
import {
  SERVICE_GROUPS,
  SERVICE_HOSTS,
  SERVICE_PORTS,
  TOOL_HOSTS,
  HOST_TARGETS,
  moduleHost,
  type ServiceModule,
} from "@jiaoji/schema";
import { SERVICE_ROLES } from "@jiaoji/db/roles";
import { describe, expect, it } from "vitest";
import { SERVICES as ROUTED } from "../../gateway/src/routes";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), "utf8").replaceAll("\r", "");
const directories = readdirSync(join(ROOT, "services"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

const SERVICES = Object.values(SERVICE_GROUPS).flat();
const compose = read("infra/compose.yaml");
const ci = read(".github/workflows/ci.yml");

function section(name: string) {
  return compose.split("\n  " + name + ":\n")[1]?.split(/^ {2}[a-z-]+:/m)[0] ?? "";
}
it("每个模块有且只有一个宿主", () => {
  expect([...SERVICES].sort()).toEqual(directories.sort());
  expect(SERVICE_HOSTS).toHaveLength(7);
});
describe.each(SERVICES)("%s 接线完整", (name: ServiceModule) => {
  const host = moduleHost(name);
  it("只在宿主部署一个进程和镜像", () => {
    expect(existsSync(join(ROOT, "services", name, "src", "main.ts"))).toBe(name === host);
    expect(!!section(name)).toBe(name === host);
    expect(section(host)).toContain("APP_DIR: services/" + host);
    expect(ci).toMatch(new RegExp("build [^\\n]*\\b" + host + "\\b"));
    expect(ci).toMatch(new RegExp("for image in [^\\n]*\\b" + host + "\\b"));
  });
  it("每个调用方仅收到需要的宿主地址", () => {
    const address = host.toUpperCase() + "_SERVICE_URL: http://" + host + ":" + SERVICE_PORTS[host];
    for (const caller of [...SERVICE_HOSTS, "api"] as const) {
      expect(section(caller).includes(address)).toBe(HOST_TARGETS[caller].includes(host));
    }
    if (host !== name) expect(compose).not.toContain(name.toUpperCase() + "_SERVICE_URL:");
  });
  it.runIf(name !== "file")("入口保留原模块的浏览器路径", () => expect(ROUTED).toContain(name));
});
describe.each(SERVICES)("%s 内部接口和数据归属", (name) => {
  const hasTables = existsSync(join(ROOT, "services", name, "src", "db.ts"));
  const host = moduleHost(name);
  const own = existsSync(join(ROOT, "packages/schema/src/internal", name + ".ts"));
  const givesTools = TOOL_HOSTS.some((target) => target === host);

  // 只对外提供页面接口的服务没有内部路由。
  it.runIf(name !== "share")("对外的内部接口有契约：自己的契约文件，或者通用的工具接口", () => {
    expect(own).toBe(true);
  });

  it.runIf(givesTools)("提供 AI 工具的，对话和助手服务都知道它的地址", () => {
    const list = compose.split("\n").find((line) => line.includes("TOOL_SERVICE_URLS:"));
    expect(list).toContain("http://" + host + ":");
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
  expect(section("file")).toMatch(/^ {6}AUTH_PUBLIC_ORIGIN:\s*$/m);
  expect(section("agent")).toContain("PROFILE_SERVICE_URL: http://profile:4007");
  expect(section("api")).not.toContain("DATABASE_URL");
  expect(section("match")).not.toContain("CONTACT_ENCRYPTION_KEY");
});
