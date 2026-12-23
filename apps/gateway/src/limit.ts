/**
 * 网关限流。按会话限单个账号，按来源地址兜底挡洪水。
 * 一场活动的两三百人常共用一个出口地址，所以地址上限给得很宽。
 * 计数在进程内：网关开多个实例时，上限按实例数放大。
 */
import { memoryRateLimiter, type RateLimiter } from "@jiaoji/service-kit";

const WINDOW_MS = 60_000;

export interface GatewayLimits {
  session?: RateLimiter;
  address?: RateLimiter;
}

/** 0 表示关掉这一项 */
export function limitsFromEnv(env: Record<string, string | undefined>): GatewayLimits {
  const limiter = (name: string, fallback: number) => {
    const limit = Number(env[name] || fallback);
    if (!Number.isInteger(limit) || limit < 0) throw new Error(`${name} 要填非负整数`);
    return limit ? memoryRateLimiter({ limit, windowMs: WINDOW_MS }) : undefined;
  };
  return {
    session: limiter("GATEWAY_RATE_PER_SESSION", 600),
    address: limiter("GATEWAY_RATE_PER_ADDRESS", 6_000),
  };
}
