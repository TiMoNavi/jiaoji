import { createHash } from "node:crypto";

// 只供当面区分同名者，不是身份凭据。按整份当次入场名单处理重号，不能随工作人员的搜索结果变化。
export function allocateReferences(prefixes: ReadonlyMap<string, string>) {
  const groups = new Map<string, string[]>();
  for (const [id, prefix] of prefixes) {
    const group = groups.get(prefix) ?? [];
    group.push(id);
    groups.set(prefix, group);
  }
  const references = new Map<string, string>();
  for (const [prefix, ids] of groups) {
    ids.sort().forEach((id, index) => {
      references.set(id, ids.length === 1 ? prefix : prefix + "-" + (index + 1));
    });
  }
  return references;
}

export function checkinReferences(admissions: ReadonlyMap<string, string>) {
  const prefixes = new Map<string, string>();
  for (const [id, visit] of admissions) {
    const alias = createHash("sha256")
      .update("checkin-reference-v1:" + visit)
      .digest("hex")
      .slice(0, 8)
      .toUpperCase();
    prefixes.set(id, alias.slice(0, 4) + "-" + alias.slice(4));
  }
  return allocateReferences(prefixes);
}
