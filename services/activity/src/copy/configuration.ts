import type { ActivityKind } from "@jiaoji/schema";
import { moduleOf } from "../service/states";
export { copyLabel } from "./labels";
export function copySettings(
  kind: ActivityKind,
  value: unknown,
  links: Readonly<Record<string, string>> = {},
) {
  const item = moduleOf(kind);
  return item.copySettings ? item.copySettings(value, links) : item.defaultConfig();
}
