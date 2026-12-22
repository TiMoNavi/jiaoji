import type { ApiErrorCode } from "@jiaoji/schema";

/**
 * 业务错误：在接口处理函数里抛出，API 层转成 { error: { code, message, details } }。
 * 经内部接口调用时原样带回给调用方，所以放在各服务共用的包里。
 */
export class AppError extends Error {
  constructor(
    public readonly code: ApiErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}
