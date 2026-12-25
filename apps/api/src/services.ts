/**
 * 本进程对外提供哪些模块（13 第 11 节 M4）。默认全部；`SERVICES=match` 之类只开一部分，
 * 配合网关的 UPSTREAM_<服务> 把这部分单独部署。代码和数据库仍是同一套：
 * 模块之间还是进程内调用，这一步分开的是进程和故障范围。
 */
export const SERVICE_NAMES = [
  "identity",
  "event",
  "material",
  "contact",
  "profile",
  "match",
  "agent",
  "assistant",
  "activity",
  /** 个人主页等由多个模块拼成的接口 */
  "me",
] as const;
export type ServiceName = (typeof SERVICE_NAMES)[number];

export function enabledServices(value: string | undefined): (name: ServiceName) => boolean {
  const wanted = (value ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  if (!wanted.length) return () => true;
  const unknown = wanted.filter((name) => !SERVICE_NAMES.includes(name as ServiceName));
  // 拼错了要在启动时就失败，否则是一个什么接口都没有的进程
  if (unknown.length) throw new Error(`SERVICES 里有不认识的名字：${unknown.join(", ")}`);
  return (name) => wanted.includes(name);
}
