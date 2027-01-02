/**
 * 谁能调用谁（13 第 4、5.2 节）。这一张表同时用于运行时拒绝和架构测试：
 * 服务代码里多出一条依赖而没登记，测试会失败；没登记的调用方在运行时被拒绝。
 */
export const SERVICE_CALLS = {
  /** core：个人主页等页面拼装 */
  api: [
    "activity",
    "agent",
    "assistant",
    "contact",
    "event",
    "identity",
    "match",
    "material",
    "notify",
    "profile",
    "roster",
    "signup",
  ],
  activity: ["event", "file", "identity", "profile", "signup"],
  agent: ["assistant", "event", "identity", "match", "profile", "tools"],
  assistant: ["activity", "identity", "profile", "signup", "tools"],
  contact: ["event", "identity", "match", "signup"],
  event: ["activity", "agent", "identity", "roster", "signup"],
  file: ["identity"],
  identity: ["signup"],
  match: ["activity", "contact", "event", "identity", "profile", "roster", "signup"],
  material: ["identity"],
  notify: ["activity", "contact", "event", "identity", "signup"],
  onboarding: ["identity"],
  profile: ["agent", "contact", "event", "file", "identity", "material", "signup"],
  roster: ["event", "identity", "onboarding", "signup"],
  share: ["event", "identity", "signup"],
  signup: ["event", "identity", "profile", "roster"],
} as const satisfies Record<string, readonly string[]>;

export type ServiceName = keyof typeof SERVICE_CALLS;

/** 能调这个服务的调用方。"tools" 指它提供给 AI 的工具接口，和它自己的业务接口分开算 */
export function allowedCallers(callee: ServiceName, kind: "api" | "tools"): ServiceName[] {
  const target = kind === "api" ? callee : "tools";
  return (Object.keys(SERVICE_CALLS) as ServiceName[]).filter((caller) =>
    (SERVICE_CALLS[caller] as readonly string[]).includes(target),
  );
}
