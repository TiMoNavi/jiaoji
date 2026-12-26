// 某些电脑的短期出站端口与开发端口重叠。整组平移只影响本次联调。
const base = Number(process.env.E2E_PORT_BASE ?? 14000);
if (!Number.isInteger(base) || base < 1 || base > 65535 - 400) {
  throw new Error("联调基准端口必须在 1 到 65135 之间");
}

export const ports = {
  core: base,
  identity: base + 2,
  contact: base + 3,
  material: base + 4,
  match: base + 5,
  agent: base + 6,
  profile: base + 7,
  event: base + 8,
  assistant: base + 9,
  activity: base + 10,
  file: base + 11,
  roster: base + 12,
  onboarding: Number(process.env.TEST_ONBOARDING_PORT || base + 13),
  signup: base + 14,
  share: base + 15,
  notify: Number(process.env.TEST_NOTIFY_PORT || base + 16),
  gateway: base + 200,
  oidc: base + 400,
};
if (!Number.isInteger(ports.onboarding) || ports.onboarding < 1 || ports.onboarding > 65535) {
  throw new Error("TEST_ONBOARDING_PORT 必须是 1 到 65535 之间的整数");
}
if (!Number.isInteger(ports.notify) || ports.notify < 1 || ports.notify > 65535) {
  throw new Error("TEST_NOTIFY_PORT 必须是 1 到 65535 之间的整数");
}
if (new Set(Object.values(ports)).size !== Object.keys(ports).length) {
  throw new Error("TEST_ONBOARDING_PORT 或 TEST_NOTIFY_PORT 和其他联调端口冲突");
}
