/**
 * 部署配置和代码要对得上。整套实测（2026-12-23）发现过两处漏配：账号服务没拿到
 * EVENT_SERVICE_URL，材料服务要的密钥不在 .env.example 里。
 * 应用容器不挂整份 .env（2026-12-24）：每个进程只拿到自己用的变量，密钥不串门。
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const read = (path: string) => readFileSync(`${ROOT}${path}`, "utf8");
const SERVICES = [
  "identity",
  "event",
  "activity",
  "file",
  "roster",
  "onboarding",
  "signup",
  "share",
  "material",
  "contact",
  "profile",
  "match",
  "agent",
  "assistant",
];
const compose = read("infra/compose.yaml");

const sources = (service: string) =>
  readdirSync(`${ROOT}services/${service}/src`, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts"))
    .map((file) => read(`services/${service}/src/${file}`))
    .join("\n");

/** compose 里某个服务那一段 */
const serviceBlock = (contents: string, service: string) => {
  const compose = contents.replaceAll("\r\n", "\n");
  const own = compose
    .split(new RegExp(`\n  ${service}:\n`))[1]!
    .split(/\n {2}[\w-]+:\n|\n {2}# /)[0]!;
  // 合并进来的公共地址表
  const urls = compose.split("\nx-service-urls: &urls\n")[1]!.split(/\n\n/)[0]!;
  return own.includes("<<: *urls") ? `${own}\n${urls}` : own;
};
const block = (service: string) => serviceBlock(compose, service);
const gives = (service: string, name: string) =>
  new RegExp(`^ +${name}:( |$)`, "m").test(block(service));
/** 端口有默认值；开发和评测用的开关不在容器里配 */
const NOT_NEEDED = /_PORT$|^MATCH_SEED_FILE$|^S3_UPLOAD_ENDPOINT$/;

describe.each(SERVICES)("%s 的部署配置", (service) => {
  it("代码读的每个变量，compose 都给了", () => {
    const code = sources(service);
    const names = [
      ...code.matchAll(/\benv\.([A-Z][A-Z0-9_]+)|\brequired\("([A-Z0-9_]+)"\)/g),
      ...code.matchAll(/\b([A-Z]+_SERVICE_URLS?)\b/g),
    ].map((match) => match[1] ?? match[2]!);
    const missing = [...new Set(names)].filter(
      (name) => !NOT_NEEDED.test(name) && !gives(service, name),
    );
    expect(missing).toEqual([]);
  });
});

describe("密钥不串门", () => {
  const APPS = ["api", "gateway", "worker", ...SERVICES];
  const holders = (name: string) => APPS.filter((app) => gives(app, name)).sort();

  it("应用容器都不挂整份 .env", () => {
    for (const app of ["migrate", ...APPS]) expect(block(app)).not.toContain("env_file");
  });

  it.each([
    ["CONTACT_ENCRYPTION_KEY", ["contact"]],
    ["IDENTITY_HASH_KEY", ["identity"]],
    ["LOGTO_CLIENT_SECRET", ["identity"]],
    ["MATERIAL_REDACTION_KEY", ["material", "worker"]],
    ["LIBRECHAT_API_KEY", ["agent"]],
    ["POSTGRES_PASSWORD", []],
  ])("%s 只给需要它的进程", (name, expected) => {
    expect(holders(name)).toEqual(expected);
  });

  it("每个调别人的服务拿到的是自己那把密钥", () => {
    for (const app of ["api", ...SERVICES]) {
      expect(block(app)).toContain(`SERVICE_TOKEN: \${SERVICE_TOKEN_${app.toUpperCase()}:-}`);
      expect(block(app).match(/SERVICE_TOKEN_[A-Z]+/g)).toHaveLength(1);
    }
  });
});

describe("数据库账号", () => {
  // migrate 容器没拿到密码，账号就建不出来，对应服务起来后连不上库
  it("连库的服务，migrate 都拿到了它的密码", () => {
    const needed = [...compose.matchAll(/:\$\{(DB_PASSWORD_[A-Z]+):-\}@postgres/g)].map(
      (match) => match[1]!,
    );
    expect(needed.length).toBeGreaterThan(0);
    expect(needed.filter((name) => !gives("migrate", name))).toEqual([]);
  });
});

describe("对象存储地址", () => {
  // 发布到宿主机的端口和容器里监听的端口不一样，容器之间要用后者
  const port = /\$\{S3_PORT:-9000\}:(\d+)/.exec(compose)![1];

  it.each(["worker", "material", "event"])("%s 用容器里的端口连 storage", (service) => {
    expect(block(service)).toContain(`S3_ENDPOINT: http://storage:${port}`);
  });
});

it("Windows 和 Linux 的换行下读到相同的服务配置与公共地址", () => {
  const lf = compose.replaceAll("\r\n", "\n");
  const crlf = lf.replaceAll("\n", "\r\n");
  for (const service of ["gateway", "migrate", "api", "worker", ...SERVICES]) {
    expect(serviceBlock(crlf, service)).toBe(serviceBlock(lf, service));
  }
});
