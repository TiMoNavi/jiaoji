import { REGISTRATION_VERSIONS } from "@jiaoji/schema";

/** 只替换已知的旧试用模板。自定义协议版本由运营方维护。 */
export function registrationVersions(env: Record<string, string | undefined>) {
  const version = (kind: keyof typeof REGISTRATION_VERSIONS, configured?: string) =>
    !configured || configured === "dev-1" || configured === `${kind}-2026-12-15-test-1`
      ? REGISTRATION_VERSIONS[kind]
      : configured;

  return {
    terms: version("terms", env.TERMS_POLICY_VERSION),
    privacy: version("privacy", env.PRIVACY_POLICY_VERSION),
  };
}
