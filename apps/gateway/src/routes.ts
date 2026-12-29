import type { ServiceModule } from "@jiaoji/schema";

/** 哪个路径归哪个业务模块。没列出的路径在入口内拼装。 */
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
] as const satisfies readonly ServiceModule[];
export type Service = (typeof SERVICES)[number];

/** 同一个前缀下只有一部分归某个服务时，按整条路径匹配；优先于前缀 */
const PATTERNS: ReadonlyArray<readonly [RegExp, Service]> = [
  [/^\/events\/by-conversation\/[^/]+$/, "agent"],
  [/^\/events\/[^/]+\/conversation(?:\/[^/]+\/review)?$/, "agent"],
  [/^\/events\/[^/]+\/activities(\/|$)/, "activity"],
  [/^\/events\/[^/]+\/notifications(\/|$)/, "notify"],
  [/^\/events\/[^/]+\/roster(\/|$)/, "roster"],
  [/^\/me\/onboarding$/, "onboarding"],
  // 入口核对目录后再交付名单，报名和成员操作仍归 signup。
  [/^\/events\/[^/]+\/(leave|members)(\/|$)/, "signup"],
  [/^\/invites\/[^/]+\/(join|people)$/, "signup"],
  [/^\/events\/[^/]+\/poster(\/|$)/, "share"],
  // /me/profile 本身（撤下发布）仍在入口内处理
  [/^\/me\/profile\/.+/, "profile"],
  [/^\/profiles\/[^/]+\/page$/, "profile"],
  [/^\/profiles\/[^/]+\/media\/[^/]+$/, "profile"],
];

/** 路径前缀不带 /api。/me、/profiles 由入口拼装多个服务的数据。 */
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

export function routeFor(pathname: string, method = "GET"): Service | undefined {
  const path = pathname.slice("/api".length);
  if (/^\/events\/[^/]+\/home\/?$/.test(path)) return;
  if (method === "POST" && path === "/contacts/requests") return;
  if (method === "GET" || method === "HEAD") {
    if (/^\/invites\/[^/]+\/people$/.test(path)) return;
    if (/^\/events\/[^/]+\/(members|notifications(?:\/[^/]+\/open)?)$/.test(path)) return;
  }
  const hit =
    PATTERNS.find(([pattern]) => pattern.test(path)) ??
    PREFIXES.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`));
  return hit?.[1];
}
