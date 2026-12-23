/**
 * 模块边界（13 第 3、4 节）：一张表只属于一个服务；模块之间不直接读表、不互相引用内部文件。
 * KNOWN 现在是空的（2026-12-22 清零）。任何越界都会让这里失败。
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../src", import.meta.url));

/** 目录属于哪个服务。 */
const SERVICE_OF: Record<string, string> = {
  account: "identity",
  auth: "identity",
  agent: "agent",
  mcp: "agent",
  contacts: "contact",
  events: "event",
  materials: "material",
  profile: "profile",
  match: "match",
  // 网关（BFF）的雏形：只做路由和页面拼装，只能用各模块的 public 接口
  me: "gateway",
};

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

/** 允许跨目录引用的公共代码 */
const SHARED_IMPORTS = ["app", "storage", "shared", "mcp/gateway", "mcp/tool"];

const KNOWN: string[] = [];

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

function violations() {
  const owner = new Map(
    Object.entries(TABLES).flatMap(([service, names]) => names.map((name) => [name, service])),
  );
  const found = new Set<string>();
  const unknownTables = new Set<string>();
  for (const module of Object.keys(SERVICE_OF)) {
    const service = SERVICE_OF[module]!;
    for (const file of files(join(SRC, module))) {
      const source = readFileSync(file, "utf8");
      for (const [, names] of source.matchAll(
        /import\s+(?!type)\{([^}]*)\}\s*from\s*"@jiaoji\/db"/g,
      )) {
        for (const raw of names!.split(",")) {
          const name = raw.trim().split(/\s+as\s+/)[0]!;
          if (!name || name.startsWith("type ") || ["schema", "createDb", "Db"].includes(name))
            continue;
          if (SHARED_TABLES.includes(name)) continue;
          if (!owner.has(name)) unknownTables.add(name);
          else if (owner.get(name) !== service) found.add(`${module} 读表 ${name}`);
        }
      }
      for (const [, path] of source.matchAll(/from\s+"\.\.\/([^"]+)"/g)) {
        const target = path!.split("/")[0]!;
        if (SHARED_IMPORTS.includes(path!) || SHARED_IMPORTS.includes(target)) continue;
        // 每个模块的 public.ts 是给别人用的读接口
        if (path === `${target}/public`) continue;
        if (SERVICE_OF[target] === service) continue;
        found.add(`${module} 引用 ${path}`);
      }
    }
  }
  return { found: [...found].sort(), unknownTables: [...unknownTables] };
}

describe("模块边界", () => {
  const { found, unknownTables } = violations();

  it("每个 src 目录和每张被引用的表都登记了归属", () => {
    const directories = readdirSync(SRC, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .filter((name) => !SHARED_IMPORTS.includes(name));
    expect(directories.filter((name) => !SERVICE_OF[name])).toEqual([]);
    expect(unknownTables).toEqual([]);
  });

  it("不新增越界；修掉的越界要从清单删除", () => {
    expect(found).toEqual([...KNOWN].sort());
  });
});

/** 从一个目录出发，沿运行时 import 能到达的代码里用到了哪些表 */
function reachableTables(directory: string): string[] {
  const seen = new Set<string>();
  const tables = new Set<string>();
  const stack = files(join(SRC, directory)).filter((file) => file.endsWith(".ts"));
  while (stack.length) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const [, typeOnly, names, spec] of source.matchAll(
      /(?:import|export)\s+(type\s+)?([^;]*?)\s+from\s+"([^"]+)"/g,
    )) {
      if (typeOnly) continue;
      if (spec === "@jiaoji/db") {
        for (const [name] of names!.matchAll(/\w+/g)) tables.add(name);
      } else if (spec!.startsWith(".")) {
        const base = join(dirname(file), spec!);
        const next = [`${base}.ts`, join(base, "index.ts")].find((path) => existsSync(path));
        if (next) stack.push(next);
      }
    }
  }
  return [...tables];
}

describe("推荐链路不读联系方式", () => {
  it.each(["match", "agent"])("%s 的代码够不到联系方式表", (directory) => {
    const tables = reachableTables(directory);
    expect(tables.length).toBeGreaterThan(0);
    expect(tables.filter((name) => TABLES.contact!.includes(name))).toEqual([]);
  });
});
