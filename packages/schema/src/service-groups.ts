/** 进程按依赖顺序排列。入口和后台任务不属于业务服务。 */
export const SERVICE_GROUPS = {
  identity: ["identity", "onboarding"],
  file: ["file", "material"],
  event: ["event", "signup", "roster", "share", "activity", "notify"],
  contact: ["contact"],
  profile: ["profile"],
  match: ["match"],
  agent: ["agent", "assistant"],
} as const;
export type ServiceHost = keyof typeof SERVICE_GROUPS;
export type ServiceModule = (typeof SERVICE_GROUPS)[ServiceHost][number];
export const SERVICE_HOSTS = Object.keys(SERVICE_GROUPS) as ServiceHost[];
export const SERVICE_PORTS: Record<ServiceHost, number> = {
  identity: 4002,
  file: 4011,
  event: 4008,
  contact: 4003,
  profile: 4007,
  match: 4005,
  agent: 4006,
};

export function moduleHost(name: ServiceModule) {
  const host = SERVICE_HOSTS.find((host) =>
    (SERVICE_GROUPS[host] as readonly string[]).includes(name),
  );
  if (!host) throw new Error("业务模块没有所属进程");
  return host;
}
