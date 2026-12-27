/** 哪个路径归哪个服务；没列出的路径归 core（页面拼装）。 */
export const SERVICES = [
  "identity",
  "event",
  "material",
  "contact",
  "profile",
  "match",
  "agent",
  "assistant",
  "activity",
  "roster",
  "onboarding",
  "signup",
  "notify",
  "share",
] as const;
export type Service = (typeof SERVICES)[number];

/** 同一个前缀下只有一部分归某个服务时，按整条路径匹配；优先于前缀 */
const PATTERNS: ReadonlyArray<readonly [RegExp, Service]> = [
  [/^\/events\/[^/]+\/activities(\/|$)/, "activity"],
  [/^\/events\/[^/]+\/notifications(\/|$)/, "notify"],
  [/^\/events\/[^/]+\/roster(\/|$)/, "roster"],
  [/^\/me\/onboarding$/, "onboarding"],
  // 邀请页和海报归 share，同一前缀下的报名和参加者名单归 signup。
  [/^\/events\/[^/]+\/(leave|members)(\/|$)/, "signup"],
  [/^\/invites\/[^/]+\/(join|people)$/, "signup"],
  [/^\/events\/[^/]+\/poster(\/|$)/, "share"],
  // /me/profile 本身（撤下发布）仍归拼页面的 core
  [/^\/me\/profile\/.+/, "profile"],
  [/^\/profiles\/[^/]+\/page$/, "profile"],
  [/^\/profiles\/[^/]+\/media\/[^/]+$/, "profile"],
];

/**
 * 路径前缀（不带 /api）到归属服务。`/me`、`/profiles` 由多个服务的数据拼成，
 * 在网关能自己拼装之前留在 core。
 */
const PREFIXES: ReadonlyArray<readonly [string, Service]> = [
  ["/account", "identity"],
  ["/auth", "identity"],
  ["/events", "event"],
  ["/invites", "share"],
  ["/materials", "material"],
  ["/contacts", "contact"],
  ["/match", "match"],
  ["/conversations", "agent"],
  ["/assistants", "assistant"],
  ["/roster", "roster"],
];

export interface Upstreams {
  core: string;
  /** 已经单独部署的服务；没填的走 core */
  services?: Partial<Record<Service, string>>;
}

export function upstreamFor(pathname: string, upstreams: Upstreams): string {
  const path = pathname.slice("/api".length);
  if (/^\/events\/[^/]+\/home\/?$/.test(path)) return upstreams.core;
  const hit =
    PATTERNS.find(([pattern]) => pattern.test(path)) ??
    PREFIXES.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`));
  return (hit && upstreams.services?.[hit[1]]) || upstreams.core;
}

/** UPSTREAM_CORE 之外，UPSTREAM_EVENT、UPSTREAM_MATCH 等按需填 */
export function upstreamsFromEnv(env: Record<string, string | undefined>): Upstreams {
  const services: Partial<Record<Service, string>> = {};
  for (const name of SERVICES) {
    const url = env[`UPSTREAM_${name.toUpperCase()}`];
    if (url) services[name] = new URL(url).origin;
  }
  return { core: new URL(env.UPSTREAM_CORE ?? "http://127.0.0.1:4000").origin, services };
}
