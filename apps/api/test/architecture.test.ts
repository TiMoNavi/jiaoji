/**
 * 模块边界（13 第 3、4 节）：一张表只属于一个服务；模块之间不直接读表、不互相引用内部文件。
 * KNOWN 现在是空的（2026-12-22 清零）。任何越界都会让这里失败。
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const SERVICES = ["identity", "event", "material", "contact", "profile", "match", "agent"];
const source = (service: string) => join(ROOT, "services", service, "src");
/** 服务能用的公共包；别的 @jiaoji/* 都不行 */
const SHARED_PACKAGES = ["db", "schema", "policy", "service-kit", "server"];

const TABLES: Record<string, string[]> = {
  identity: [
    "users",
    "identities",
    "identitySessions",
    "identityFlows",
    "identityRateLimits",
    "handleRedirects",
    "consents",
    "userAvatars",
  ],
  event: [
    "events",
    "eventProfiles",
    "eventMembers",
    "eventPosts",
    "eventPostImages",
    "eventPostComments",
    "eventPostLikes",
    "eventChatEdits",
  ],
  material: ["materials", "materialChunks", "materialRedactions", "linkSnapshots", "media"],
  contact: ["contactChannels", "contactQrCodes", "contactGrants", "contactAccessLog"],
  profile: [
    "profileSnapshots",
    "facts",
    "factRevisions",
    "layouts",
    "publications",
    "profileHeads",
    "builderSessions",
    "onboardingProfiles",
  ],
  agent: ["conversations", "messages", "agentRuns", "toolCalls"],
};

/** 事件收发的公共表，每个服务拆出去后各有一份 */
const SHARED_TABLES = ["outbox", "processedEvents"];

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}
const typescript = (dir: string) => files(dir).filter((file) => file.endsWith(".ts"));

/** 越界：读别的服务的表，引用别的服务的包，或者用相对路径走出自己的 src */
function violations(service: string, dir = source(service)) {
  const owner = new Map(
    Object.entries(TABLES).flatMap(([name, tables]) => tables.map((table) => [table, name])),
  );
  const found = new Set<string>();
  for (const file of typescript(dir)) {
    const text = readFileSync(file, "utf8");
    const at = file.slice(ROOT.length);
    for (const [, names] of text.matchAll(/import\s+(?!type)\{([^}]*)\}\s*from\s*"@jiaoji\/db"/g)) {
      for (const raw of names!.split(",")) {
        const name = raw.trim().split(/\s+as\s+/)[0]!;
        if (!name || name.startsWith("type ") || ["schema", "createDb", "Db"].includes(name))
          continue;
        if (SHARED_TABLES.includes(name)) continue;
        if (owner.get(name) !== service) found.add(`${at} 读表 ${name}`);
      }
    }
    for (const [, spec] of text.matchAll(/(?:from\s+|import\(\s*|^import\s+)"([^"]+)"/gm)) {
      const shared = spec!.match(/^@jiaoji\/([^/]+)/)?.[1];
      if (shared && !SHARED_PACKAGES.includes(shared)) found.add(`${at} 引用 ${spec}`);
      if (spec!.startsWith(".") && !join(dirname(file), spec!).startsWith(dir))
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

  it.each(SERVICES)("%s 只读自己的表、只引用公共包", (service) => {
    expect(violations(service)).toEqual([]);
  });

  it.each(SERVICES)("%s 的 package.json 不依赖别的服务", (service) => {
    const manifest = JSON.parse(
      readFileSync(join(ROOT, "services", service, "package.json"), "utf8"),
    ) as { dependencies: Record<string, string> };
    const others = Object.keys(manifest.dependencies)
      .filter((name) => name.startsWith("@jiaoji/"))
      .filter((name) => !SHARED_PACKAGES.includes(name.slice("@jiaoji/".length)));
    expect(others).toEqual([]);
  });

  it("公共包不引用任何服务", () => {
    const text = typescript(join(ROOT, "packages", "server", "src"))
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    for (const service of SERVICES) expect(text).not.toContain(`"@jiaoji/${service}`);
  });
});

/** 从一个服务出发，沿运行时 import 能到达的代码（含公共包）里用到了哪些表 */
function reachableTables(service: string): string[] {
  const seen = new Set<string>();
  const tables = new Set<string>();
  const stack = typescript(source(service));
  while (stack.length) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const text = readFileSync(file, "utf8");
    for (const [, typeOnly, names, spec] of text.matchAll(
      /(?:import|export)\s+(type\s+)?([^;]*?)\s+from\s+"([^"]+)"/g,
    )) {
      if (typeOnly) continue;
      if (spec === "@jiaoji/db") {
        for (const [name] of names!.matchAll(/\w+/g)) tables.add(name);
        continue;
      }
      const base = spec!.startsWith(".")
        ? join(dirname(file), spec!)
        : spec === "@jiaoji/server"
          ? join(ROOT, "packages", "server", "src", "index")
          : null;
      if (!base) continue;
      const next = [`${base}.ts`, join(base, "index.ts")].find((path) => existsSync(path));
      if (next) stack.push(next);
    }
  }
  return [...tables];
}

describe("推荐链路不读联系方式", () => {
  it.each(["match", "agent"])("%s 的代码够不到联系方式表", (service) => {
    expect(seenFiles(service)).toBeGreaterThan(0);
    expect(reachableTables(service).filter((name) => TABLES.contact!.includes(name))).toEqual([]);
  });
});

const seenFiles = (service: string) => typescript(source(service)).length;

describe("core 的页面拼装", () => {
  it("me 不直接读任何表", () => {
    const text = typescript(join(ROOT, "apps", "api", "src", "me"))
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    expect(text).not.toContain('from "@jiaoji/db/schema"');
    for (const table of Object.values(TABLES).flat())
      expect(text).not.toMatch(
        new RegExp(`import\\s+\\{[^}]*\\b${table}\\b[^}]*\\}\\s*from\\s*"@jiaoji/db"`),
      );
  });
});
