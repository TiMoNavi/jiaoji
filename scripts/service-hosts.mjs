/** 本地开发、联调、独立检查共用生产进程清单。 */
import { tsImport } from "tsx/esm/api";
const layout = await tsImport("../packages/schema/src/service-groups.ts", import.meta.url);
export const {
  SERVICE_HOSTS,
  SERVICE_GROUPS,
  SERVICE_PORTS,
  TOOL_HOSTS,
  HOST_TARGETS,
  moduleHost,
} = layout;

export function serviceAddresses(host, ports) {
  const url = (name) => "http://127.0.0.1:" + ports[name];
  const pairs = (HOST_TARGETS[host] ?? []).map((name) => [
    name.toUpperCase() + "_SERVICE_URL",
    url(name),
  ]);
  if (host === "agent") pairs.push(["TOOL_SERVICE_URLS", TOOL_HOSTS.map(url).join(",")]);
  return Object.fromEntries(pairs);
}
