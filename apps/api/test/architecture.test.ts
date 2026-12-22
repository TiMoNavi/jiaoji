/**
 * 模块边界（13 第 3、4 节）：一张表只属于一个服务；模块之间不直接读表、不互相引用内部文件。
 * 现有的越界记在 KNOWN 里，只许减少：新增越界会失败，已经修掉却没从清单删掉也会失败。
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../src", import.meta.url));

/** 目录属于哪个服务。me 是待拆分的混合模块，不拥有任何表。 */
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
  me: "me",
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
  ],
  material: ["materials", "materialChunks", "materialRedactions", "linkSnapshots", "media"],
  contact: ["contactChannels", "contactQrCodes", "contactGrants", "contactAccessLog"],
  profile: [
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
const SHARED_IMPORTS = ["app", "storage", "mcp/gateway", "mcp/tool"];

const KNOWN: string[] = [
  "contacts 引用 me/seal",
  "contacts 读表 eventMembers",
  "contacts 读表 userAvatars",
  "contacts 读表 users",
  "events 引用 agent/privacy",
  "events 读表 conversations",
  "events 读表 messages",
  "events 读表 profileHeads",
  "events 读表 users",
  "match 引用 materials/files",
  "match 引用 profile/service",
  "match 读表 consents",
  "match 读表 eventMembers",
  "match 读表 factRevisions",
  "match 读表 facts",
  "match 读表 profileHeads",
  "match 读表 publications",
  "match 读表 users",
  "materials 读表 users",
  "me 引用 agent/privacy",
  "me 引用 materials/service",
  "me 引用 profile/service",
  "me 读表 contactAccessLog",
  "me 读表 contactChannels",
  "me 读表 contactGrants",
  "me 读表 contactQrCodes",
  "me 读表 conversations",
  "me 读表 eventMembers",
  "me 读表 identities",
  "me 读表 onboardingProfiles",
  "me 读表 userAvatars",
  "me 读表 users",
  "profile 引用 materials/service",
  "profile 读表 consents",
  "profile 读表 contactGrants",
  "profile 读表 conversations",
  "profile 读表 eventMembers",
  "profile 读表 materialChunks",
  "profile 读表 materials",
  "profile 读表 messages",
  "profile 读表 userAvatars",
  "profile 读表 users",
];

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
