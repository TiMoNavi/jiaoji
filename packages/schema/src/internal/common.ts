/**
 * 服务之间的内部接口（13 第 5 节）。调用方和提供方共用这一份定义；同一进程时直接
 * 调本地实现，拆开后经 HTTP。只在内网暴露，前端和网关都到不了。
 */
import { z } from "zod";

export const method = <I extends z.ZodType, O extends z.ZodType>(
  input: I,
  output: O,
  /** 默认 5 秒；抓网页、读图这类慢操作单独放宽 */
  timeoutMs?: number,
) => ({ input, output, timeoutMs, retry: false });

/** 只读方法：没有副作用，对方暂时连不上时调用方可以再试一次 */
export const query = <I extends z.ZodType, O extends z.ZodType>(
  input: I,
  output: O,
  timeoutMs?: number,
) => ({ input, output, timeoutMs, retry: true });

export const Done = z.object({});

export type InternalContract = Record<
  string,
  { input: z.ZodType; output: z.ZodType; timeoutMs?: number; retry?: boolean }
>;

/** 一组内部接口的实现或客户端 */
export type InternalApi<C extends InternalContract> = {
  [K in keyof C]: (input: z.output<C[K]["input"]>) => Promise<z.output<C[K]["output"]>>;
};
