/**
 * 部署配置和代码要对得上。整套实测（2026-12-23）发现过两处漏配：账号服务没拿到
 * EVENT_SERVICE_URL，材料服务要的密钥不在 .env.example 里。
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
  "material",
  "contact",
  "profile",
  "match",
  "agent",
  "assistant",
];
const compose = read("infra/compose.yaml");
const example = read("infra/.env.example");

const sources = (service: string) =>
  readdirSync(`${ROOT}services/${service}/src`)
    .filter((file) => file.endsWith(".ts"))
    .map((file) => read(`services/${service}/src/${file}`))
    .join("\n");

/** compose 里某个服务那一段 */
const block = (service: string) => {
  const own = compose
    .split(new RegExp(`\n  ${service}:\n`))[1]!
    .split(/\n {2}[\w-]+:\n|\n {2}# /)[0]!;
  // 合并进来的公共地址表
  const urls = compose.split("\nx-service-urls: &urls\n")[1]!.split(/\n\n/)[0]!;
  return own.includes("<<: *urls") ? `${own}\n${urls}` : own;
};

describe.each(SERVICES)("%s 的部署配置", (service) => {
  it("代码读的其他服务地址，compose 都给了", () => {
    const read = sources(service).match(/\b[A-Z]+_SERVICE_URLS?\b|\bCORE_INTERNAL_URL\b/g) ?? [];
    const missing = [...new Set(read)].filter((name) => !block(service).includes(`${name}:`));
    expect(missing).toEqual([]);
  });

  it("必需的变量，compose 或 .env.example 里有", () => {
    const required = [...sources(service).matchAll(/required\("([A-Z0-9_]+)"\)/g)].map(
      (match) => match[1]!,
    );
    const missing = required.filter(
      (name) => !block(service).includes(`${name}:`) && !new RegExp(`^${name}=`, "m").test(example),
    );
    expect(missing).toEqual([]);
  });
});

describe("对象存储地址", () => {
  // 发布到宿主机的端口和容器里监听的端口不一样，容器之间要用后者
  const port = /\$\{S3_PORT:-9000\}:(\d+)/.exec(compose)![1];

  it.each(["worker", "material", "event"])("%s 用容器里的端口连 storage", (service) => {
    expect(block(service)).toContain(`S3_ENDPOINT: http://storage:${port}`);
  });
});
