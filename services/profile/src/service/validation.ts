import { OpError } from "./types";

export function issuesText(error: { issues: Array<{ path: PropertyKey[]; message: string }> }) {
  return error.issues
    .map((i) => (i.path.length ? `${i.path.join(".")}：${i.message}` : i.message))
    .join("；");
}

/** JSON Pointer 写入：/details/0 */
export function setAtPointer(data: Record<string, unknown>, pointer: string, value: unknown) {
  const next = structuredClone(data);
  const parts = pointer
    .split("/")
    .slice(1)
    .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"));
  if (!parts.length) throw new OpError("validation_failed", "path 不能为空");
  let cursor = next as Record<string, unknown>;
  for (const part of parts.slice(0, -1)) {
    if (cursor[part] === undefined || cursor[part] === null)
      throw new OpError("validation_failed", `path ${pointer} 指向的位置不存在`);
    cursor = cursor[part] as Record<string, unknown>;
  }
  cursor[parts.at(-1)!] = value;
  return next;
}
