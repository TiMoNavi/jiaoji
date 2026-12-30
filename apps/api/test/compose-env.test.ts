/** 只看部署模板与源码。合并的模块仍逐个核对，配置由实际启动的进程接收。 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  HOST_TARGETS,
  SERVICE_GROUPS,
  SERVICE_HOSTS,
  SERVICE_PORTS,
  TOOL_HOSTS,
  moduleHost,
  type ServiceHost,
} from "@jiaoji/schema/service-groups";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const compose = read("infra/compose.yaml");
const modules = Object.values(SERVICE_GROUPS).flat();
const callers = ["api", ...SERVICE_HOSTS] as const;
const containers = [...callers, "worker", "migrate"] as const;
const units = [
  ...modules.map((name) => ({ name, host: moduleHost(name), folder: "services" })),
  ...["api", "gateway", "worker"].map((name) => ({
    name,
    host: name === "gateway" ? "api" : name,
    folder: "apps",
  })),
];

function serviceBlock(contents: string, service: string) {
  const parts = contents.replaceAll("\r\n", "\n").split(`\n  ${service}:\n`);
  if (parts.length !== 2) throw new Error(`应当恰好有一个 ${service} 容器`);
  return parts[1]!.split(/^ {2}[\w-]+:|^\S/m)[0]!.trimEnd();
}

// 应用逐项声明环境变量。只读取 environment 的直接成员，避免把构建参数或注释当作配置。
function environment(service: string, contents = compose) {
  const parts = serviceBlock(contents, service).split(/^ {4}environment:\n/m);
  if (parts.length !== 2) throw new Error(`${service} 缺少独立的环境变量配置`);
  const lines = parts[1]!.split(/^ {0,4}\S/m)[0]!.split("\n");
  const entries = new Map<string, string>();
  for (const line of lines) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    const field = /^ {6}([A-Z][A-Z0-9_]+):(?: +(.*))?$/.exec(line);
    if (!field || entries.has(field[1]!)) throw new Error(`${service} 的变量必须逐项且只声明一次`);
    entries.set(field[1]!, field[2] ?? "");
  }
  return entries;
}

function sources(folder: string, name: string) {
  const path = join(folder, name, "src");
  return readdirSync(join(ROOT, path), { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts"))
    .map((file) => read(join(path, file)))
    .join("\n");
}

function settings(code: string) {
  // 入口有 GATEWAY_HOST 时不会再取兼容的 API_HOST。各容器内部端口由代码给出默认值。
  const source = code
    .replace(/\benv\.GATEWAY_HOST\s*\?\?\s*env\.API_HOST\b/g, "env.GATEWAY_HOST")
    .replace(/\benv\.[A-Z]+_PORT\s*\?\?\s*\d+/g, "");
  const names = [
    ...source.matchAll(
      /\benv\.([A-Z][A-Z0-9_]+)|\b(?:required|limiter|threshold)\("([A-Z0-9_]+)"/g,
    ),
    ...source.matchAll(/\b([A-Z]+_SERVICE_URLS?)\b/g),
  ].map((match) => match[1] ?? match[2]!);
  for (const match of source.matchAll(/\bconst\s*\{([^{}]+)\}\s*=\s*env\b/g)) {
    names.push(...(match[1]!.match(/\b[A-Z][A-Z0-9_]+\b/g) ?? []));
  }
  // 仅本地评测通过文件装入虚构用户。
  return [...new Set(names)].filter((name) => name !== "MATCH_SEED_FILE");
}

it("每个业务模块配一个宿主，部署只启动七个宿主、入口、后台任务和一次迁移", () => {
  const directories = readdirSync(join(ROOT, "services"), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  expect([...modules].sort()).toEqual(directories.sort());
  expect(SERVICE_HOSTS).toHaveLength(7);
  const app = [...compose.matchAll(/^ {2}([\w-]+):\r?$/gm)]
    .map((match) => match[1]!)
    .filter((name) => /^ {4}profiles: \[app\]$/m.test(serviceBlock(compose, name)));
  expect(app.sort()).toEqual([...containers].sort());
});

it.each(units)("$name 的源码所需配置都交给了 $host", ({ name, host, folder }) => {
  const code = sources(folder, name);
  expect(code.length).toBeGreaterThan(0);
  expect(serviceBlock(compose, host)).toContain(`APP_DIR: ${folder}/${host},`);
  const env = environment(host);
  expect(settings(code).filter((key) => !env.has(key))).toEqual([]);
});

const address = (host: ServiceHost) => `http://${host}:${SERVICE_PORTS[host]}`;

it.each(callers)("%s 只收到需要的服务地址，工具按宿主合并", (host) => {
  const env = environment(host);
  const addresses = [...env].filter(([key]) => key.endsWith("_SERVICE_URL"));
  const expected = HOST_TARGETS[host].map((name) => [
    name.toUpperCase() + "_SERVICE_URL",
    address(name),
  ]);
  expect(Object.fromEntries(addresses)).toEqual(Object.fromEntries(expected));
  expect(env.get("TOOL_SERVICE_URLS")).toBe(
    host === "agent" ? TOOL_HOSTS.map(address).join(",") : undefined,
  );
  const port = host === "api" ? 4200 : SERVICE_PORTS[host];
  expect(serviceBlock(compose, host)).toContain(`http://127.0.0.1:${port}/readyz`);
});

const holders = (key: string) => containers.filter((host) => environment(host).has(key)).sort();
// 同一份密钥也不能借其他变量名传给无关进程。
function references(key: string) {
  const pattern = new RegExp("\\$\\{?" + key + "\\b");
  return containers
    .filter((host) => {
      const env = environment(host);
      return env.has(key) || [...env.values()].some((value) => pattern.test(value));
    })
    .sort();
}

it("工具地址只交给对话，后台任务和迁移不接收业务服务地址", () => {
  expect(holders("TOOL_SERVICE_URLS")).toEqual(["agent"]);
  expect(environment("agent").get("LIBRECHAT_URL")).toBe("http://librechat:3080");
  for (const host of ["migrate", "worker"]) {
    expect([...environment(host).keys()].filter((name) => name.endsWith("_SERVICE_URL"))).toEqual(
      [],
    );
  }
});

describe("密钥和专用配置只交给对应进程", () => {
  it("应用和迁移容器都不挂整份环境文件", () => {
    for (const host of containers) expect(serviceBlock(compose, host)).not.toContain("env_file");
  });

  it.each([
    ["CONTACT_ENCRYPTION_KEY", ["contact"]],
    ["IDENTITY_HASH_KEY", ["identity"]],
    ["LOGTO_CLIENT_SECRET", ["identity"]],
    ["MATERIAL_REDACTION_KEY", ["file", "worker"]],
    ["MATERIAL_PARSER_TOKEN", ["file", "worker"]],
    ["S3_SECRET_ACCESS_KEY", ["event", "file", "worker"]],
    ["LIBRECHAT_API_KEY", ["agent"]],
    ["LIBRECHAT_SERVICE_PASSWORD", ["agent"]],
    ["MCP_SERVICE_KEY", ["agent"]],
    ["EVENT_DRAFT_API_KEY", ["event"]],
    ["JIAOJI_WINDOW_ALLOWLIST", ["event"]],
    ["CREATION_DRAFT_DAILY_LIMIT", ["agent"]],
    ["DEEPSEEK_API_KEY", ["agent", "event", "file", "match", "worker"]],
  ] as const)("%s 只给需要它的进程", (name, expected) => {
    expect(holders(name)).toEqual(expected);
    expect(references(name)).toEqual(expected);
    for (const host of expected) expect(environment(host).get(name)).toBe("");
  });

  it("每个调用方只拿自己的令牌与公共摘要", () => {
    expect(holders("SERVICE_TOKEN")).toEqual([...callers].sort());
    expect(holders("INTERNAL_CALLER_HASHES")).toEqual([...callers].sort());
    for (const host of callers) {
      const token = "SERVICE_TOKEN_" + host.toUpperCase();
      expect(environment(host).get("SERVICE_TOKEN")).toBe(`\${${token}:-}`);
      expect(references(token)).toEqual([host]);
      expect(serviceBlock(compose, host).match(/SERVICE_TOKEN_[A-Z]+/g)).toEqual([token]);
    }
  });
});

const password = (host: ServiceHost) => "DB_PASSWORD_" + host.toUpperCase();
const passwords = SERVICE_HOSTS.map(password).sort();

describe("生成和迁移脚本", () => {
  it("生成脚本与公开样板都覆盖七个数据库密码和八个调用令牌", () => {
    const script = read("infra/gen-env.sh").replaceAll("\r\n", "\n");
    const services = /^services="([^"]+)"$/m.exec(script)?.[1]?.split(" ");
    expect(services?.sort()).toEqual(SERVICE_HOSTS.map((name) => name.toUpperCase()).sort());
    expect(script).toContain('callers="API $services"');
    const example = read("infra/.env.example");
    const keys = [...example.matchAll(/^((?:DB_PASSWORD|SERVICE_TOKEN)_[A-Z]+)=/gm)].map(
      (m) => m[1],
    );
    const tokens = callers.map((name) => "SERVICE_TOKEN_" + name.toUpperCase());
    expect(keys.sort()).toEqual([...passwords, ...tokens].sort());
  });

  it("迁移先建表再建账号，拿到且只拿到七个宿主的登录密码", () => {
    const needed = [...compose.matchAll(/:\$\{(DB_PASSWORD_[A-Z]+):-\}@postgres/g)].map(
      (m) => m[1]!,
    );
    expect(needed.sort()).toEqual(passwords);
    expect(
      [...environment("migrate").keys()].filter((key) => key.startsWith("DB_PASSWORD_")).sort(),
    ).toEqual(passwords);
    expect(serviceBlock(compose, "migrate")).toMatch(
      /scripts\/migrate\.ts && .*scripts\/roles\.ts/,
    );
  });
});

describe("数据库连接", () => {
  it.each(SERVICE_HOSTS)("%s 使用自己的单库账号或专用分库配置，等迁移成功才启动", (host) => {
    const env = environment(host);
    const override = "APP_" + host.toUpperCase() + "_DATABASE_URL";
    const connection = `postgres://jiaoji_${host}_app:\${${password(host)}:-}@postgres:5432/\${POSTGRES_DB}`;
    expect(env.get("DATABASE_URL")).toBe(`\${${override}:-${connection}}`);
    expect(references(override)).toEqual([host]);
    expect(references(password(host))).toEqual([host, "migrate"].sort());
    expect(holders(password(host))).toEqual(["migrate"]);
    expect(environment("migrate").get(password(host))).toBe("");
    expect(serviceBlock(compose, host)).toContain(
      "migrate: { condition: service_completed_successfully }",
    );
  });

  it("入口不连库，只有迁移和后台任务在连接串里引用主管理密码", () => {
    expect(serviceBlock(compose, "api")).not.toMatch(/DATABASE_URL|DB_PASSWORD|POSTGRES_PASSWORD/);
    expect(holders("POSTGRES_PASSWORD")).toEqual([]);
    expect(references("POSTGRES_PASSWORD")).toEqual(["migrate", "worker"]);
    for (const host of ["migrate", "worker"]) {
      expect(environment(host).get("DATABASE_URL")).toBe(
        "postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB}",
      );
    }
    for (const host of [...SERVICE_HOSTS, "migrate", "worker"]) {
      expect(environment(host).get("REDIS_URL")).toBe("redis://redis:6379");
    }
  });
});

describe("对象存储地址", () => {
  const storage = serviceBlock(compose, "storage");
  const port = /\$\{S3_PORT:-9000\}:(\d+)/.exec(storage)?.[1];

  it.each(["worker", moduleHost("material"), moduleHost("event")])(
    "%s 用容器里的端口连 storage",
    (host) => {
      expect(port).toBeDefined();
      expect(environment(host).get("S3_ENDPOINT")).toBe(`http://storage:${port}`);
    },
  );

  it("文件和材料的上传地址使用宿主端口，解析走容器内网", () => {
    expect(holders("S3_UPLOAD_ENDPOINT")).toEqual(["file"]);
    const env = environment("file");
    expect(env.get("S3_UPLOAD_ENDPOINT")).toBe("http://localhost:${S3_PORT:-9000}");
    expect(env.get("MATERIAL_PARSER_URL")).toBe("${APP_MATERIAL_PARSER_URL:-http://parser:4052}");
  });
});

it("构建参数、注释和相邻容器的同名变量不能代替本容器的配置", () => {
  const sample = [
    "services:",
    "  first:",
    "    build:",
    "      AUTH_PUBLIC_ORIGIN: dummy",
    "    environment:",
    "      # AUTH_PUBLIC_ORIGIN:",
    "      NODE_ENV:",
    "  second:",
    "    environment:",
    "      AUTH_PUBLIC_ORIGIN:",
  ].join("\n");
  expect([...environment("first", sample).keys()]).toEqual(["NODE_ENV"]);
  expect([...environment("second", sample).keys()]).toEqual(["AUTH_PUBLIC_ORIGIN"]);
  const duplicate = sample.replace("# AUTH_PUBLIC_ORIGIN:", "NODE_ENV:");
  expect(() => environment("first", duplicate)).toThrow("只声明一次");
});

it("Windows 和 Linux 换行下，各容器读取的配置与地址相同", () => {
  const lf = compose.replaceAll("\r\n", "\n");
  const crlf = lf.replaceAll("\n", "\r\n");
  for (const host of containers) {
    expect(serviceBlock(crlf, host)).toBe(serviceBlock(lf, host));
    expect(environment(host, crlf)).toEqual(environment(host, lf));
  }
});
