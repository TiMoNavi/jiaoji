import { SERVICE_PORTS } from "../service-hosts.mjs";
// 某些电脑的短期出站端口与开发端口重叠。整组平移只影响本次联调。
const base = Number(process.env.E2E_PORT_BASE ?? 14000);
if (!Number.isInteger(base) || base < 1 || base > 65535 - 400) {
  throw new Error("联调基准端口必须在 1 到 65135 之间");
}

// 兼容之前按初步资料、通知指定的端口，合并后对整个宿主生效。
const selected = {
  identity: process.env.TEST_IDENTITY_PORT ?? process.env.TEST_ONBOARDING_PORT,
  event: process.env.TEST_EVENT_PORT ?? process.env.TEST_NOTIFY_PORT,
};
function port(name, value) {
  const n = Number(selected[name] || base + value - 4000);
  if (!Number.isInteger(n) || n < 1 || n > 65535)
    throw new Error(name + " 端口必须是 1 到 65535 之间的整数");
  return n;
}
export const ports = {
  ...Object.fromEntries(
    Object.entries(SERVICE_PORTS).map(([key, value]) => [key, port(key, value)]),
  ),
  gateway: base + 200,
  oidc: base + 400,
};
if (new Set(Object.values(ports)).size !== Object.keys(ports).length) {
  throw new Error("指定端口和其他联调端口冲突");
}
