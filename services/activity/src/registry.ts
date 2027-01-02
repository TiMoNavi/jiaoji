import { ACTIVITY_KINDS, blockDefinition, type ActivityKind } from "@jiaoji/schema";
import { implementations } from "./generated/extensions/registry";
import type { AnyModule } from "./framework";

function sameSet(left: string[], right: readonly string[]) {
  return left.length === right.length && left.every((key) => right.includes(key));
}

export function bindActivity(kind: ActivityKind, module: AnyModule) {
  const def = blockDefinition(kind);
  const same =
    module &&
    module.kind === kind &&
    module.version === def.version &&
    module.title === def.title &&
    sameSet(module.provides, def.provides) &&
    sameSet(Object.keys(module.needs), Object.keys(def.needs)) &&
    Object.entries(module.needs).every(([key, res]) => def.needs[key] === res) &&
    sameSet(Object.keys(module.actions), Object.keys(def.actions));
  if (!same) throw new Error(kind + " 板块的名称、版本、连接或操作与说明不一致");
  for (const [key, action] of Object.entries(module.actions)) {
    const roles = [...action.roles, ...(action.onsite ? ["onsite"] : [])];
    if (!sameSet(roles, def.actions[key] ?? []))
      throw new Error(kind + "." + key + " 的操作权限与说明不一致");
  }
  return module;
}

const table: Record<ActivityKind, AnyModule> = implementations;
export const MODULES = Object.fromEntries(
  ACTIVITY_KINDS.map((kind) => [kind, bindActivity(kind, table[kind])]),
) as Record<ActivityKind, AnyModule>;
