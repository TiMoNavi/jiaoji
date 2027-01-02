/**
 * 模块边界（13 第 3、4 节）：一张表只属于一个服务；模块之间不直接读表、不互相引用内部文件。
 * 同组宿主只能装配原模块的公开入口。导入图、SQL 和调用方向另由脚本核对。
 */
import { SERVICE_GROUPS, SERVICE_HOSTS, moduleHost, type ServiceModule } from "@jiaoji/schema";
import { SERVICE_CALLS } from "@jiaoji/service-kit";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const SERVICES = Object.values(SERVICE_GROUPS).flat();
const source = (service: string) => join(ROOT, "services", service, "src");
/** 服务能用的公共包；别的 @jiaoji/* 都不行 */
const SHARED_PACKAGES = ["db", "schema", "policy", "service-kit", "server"];

/** 每个服务声明的表，直接从它的 db.ts 里读；share 目前不持久化 */
const TABLES: Record<string, string[]> = Object.fromEntries(
  SERVICES.map((service) => {
    const path = join(source(service), "db.ts");
    const text = existsSync(path) ? readFileSync(path, "utf8") : "";
    return [
      service,
      [...text.matchAll(/^export const (\w+) = \w+Schema\.table/gm)].map((m) => m[1]!),
    ];
  }),
);

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}
const typescript = (dir: string) => files(dir).filter((file) => file.endsWith(".ts"));

/** 越界：引用别的服务的包（表也在里面），或者用相对路径走出自己的 src */
function violations(service: ServiceModule, dir = source(service)) {
  const found = new Set<string>();
  for (const file of typescript(dir)) {
    const text = readFileSync(file, "utf8");
    const at = file.slice(ROOT.length);
    for (const [, spec] of text.matchAll(/(?:from\s+|import\(\s*|^import\s+)"([^"]+)"/gm)) {
      const shared = spec!.match(/^@jiaoji\/([^/]+)/)?.[1];
      if (shared && !SHARED_PACKAGES.includes(shared)) {
        const child = SERVICES.find((name) => name === shared);
        const allowed =
          child &&
          moduleHost(child) === service &&
          /^@jiaoji\/[^/]+(?:\/(?:public|compose))?$/.test(spec!);
        if (!allowed) found.add(at + " 引用 " + spec);
      }
      if (spec!.startsWith(".") && !join(dirname(file), spec!).startsWith(dir + sep))
        found.add(`${at} 引用 ${spec}`);
    }
  }
  return [...found].sort();
}

describe("模块边界", () => {
  it("services 下的每个目录都登记了归属", () => {
    const directories = readdirSync(join(ROOT, "services"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    expect(directories.sort()).toEqual([...SERVICES].sort());
  });

  it.each(SERVICES)("%s 只引用公共包或本组公开入口", (service) => {
    expect(violations(service)).toEqual([]);
  });

  it.each(SERVICES)("%s 的运行依赖恰好包含需要装配的模块", (service) => {
    const manifest = JSON.parse(
      readFileSync(join(ROOT, "services", service, "package.json"), "utf8"),
    ) as { dependencies: Record<string, string> };
    const others = Object.keys(manifest.dependencies)
      .filter((name) => name.startsWith("@jiaoji/"))
      .filter((name) => !SHARED_PACKAGES.includes(name.slice("@jiaoji/".length)));
    const children = SERVICES.filter((item) => moduleHost(item) === service && item !== service);
    expect(others.sort()).toEqual(children.map((s) => "@jiaoji/" + s).sort());
  });

  it("公共包不引用任何服务", () => {
    const text = typescript(join(ROOT, "packages", "server", "src"))
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    for (const service of SERVICES) expect(text).not.toContain(`"@jiaoji/${service}`);
  });
});

describe("表的归属", () => {
  it.each(SERVICES)("%s 只把表建在自己的 schema 里", (service) => {
    const path = join(source(service), "db.ts");
    if (!existsSync(path)) return;
    const text = readFileSync(path, "utf8");
    expect([...text.matchAll(/pgSchema\("(\w+)"\)/g)].map((m) => m[1])).toEqual([service]);
    expect(text).not.toContain("pgTable(");
  });

  it("公共包里没有业务表", () => {
    const text = typescript(join(ROOT, "packages", "db", "src"))
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    expect([...text.matchAll(/pgSchema\("(\w+)"\)/g)].map((m) => m[1])).toEqual(["shared"]);
  });

  it("读到了各服务的表", () => {
    for (const service of SERVICES.filter((name) => name !== "share"))
      expect(TABLES[service]!.length).toBeGreaterThan(0);
  });
});

/** 服务之间的同步调用（13 第 4 节的表）。tools 指经通用接口调提供 AI 工具的服务 */

describe("服务之间的依赖", () => {
  it.each(SERVICES)("%s 只调用登记过的服务", (service) => {
    const code = typescript(source(service))
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    const called = [...code.matchAll(/internalClient\(\s*"(\w+)"/g)].map((m) => m[1]!);
    expect([...new Set(called)].sort()).toEqual(SERVICE_CALLS[service] ?? []);
  });
});

it("只有七个业务凭据和入口凭据", () => {
  expect(Object.keys(SERVICE_CALLS).sort()).toEqual([...SERVICE_HOSTS, "api"].sort());
});

describe("入口的页面拼装", () => {
  it("生产代码不连数据库，也不装配别的服务", () => {
    const manifest = JSON.parse(
      readFileSync(join(ROOT, "apps", "api", "package.json"), "utf8"),
    ) as {
      dependencies: Record<string, string>;
    };
    const workspace = Object.keys(manifest.dependencies).filter((n) => n.startsWith("@jiaoji/"));
    expect(workspace.sort()).toEqual([
      "@jiaoji/gateway",
      "@jiaoji/schema",
      "@jiaoji/server",
      "@jiaoji/service-kit",
    ]);
  });

  it("me 不直接读任何表", () => {
    const text = typescript(join(ROOT, "apps", "api", "src", "me"))
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    expect(text).not.toMatch(/from "@jiaoji\/\w+\/db"/);
    for (const table of Object.values(TABLES).flat())
      expect(text).not.toMatch(new RegExp(`import\\s+\\{[^}]*\\b${table}\\b[^}]*\\}\\s*from`));
  });
});
