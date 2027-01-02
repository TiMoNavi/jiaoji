type Operation = "对话" | "服务账号登录" | "助手同步";
export const MAX_ERROR_BYTES = 8 * 1024;
export const ERROR_WAIT_MS = 1000;

function fields(value: unknown) {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function statusCode(value: unknown) {
  if (typeof value === "string" && /^[45]\d\d$/u.test(value)) return Number(value);
  if (typeof value === "number" && Number.isInteger(value) && value >= 400 && value < 600)
    return value;
}

function statusCategory(status?: number) {
  if (status === 401) return "密钥或账号认证失败";
  if (status === 402) return "余额不足";
  if (status === 403) return "权限不足";
  if (status === 408 || status === 504) return "请求超时";
  if (status === 429) return "请求过于频繁";
}

// 只识别协议字段和运行库错误码。日志中不拼接任何上游字符串。
function protocolCategory(code: unknown) {
  switch (code) {
    case "invalid_api_key":
    case "authentication_error":
    case "unauthorized":
      return "密钥或账号认证失败";
    case "forbidden":
    case "permission_error":
      return "权限不足";
    case "insufficient_balance":
      return "余额不足";
    case "insufficient_quota":
      return "可用额度不足";
    case "rate_limit_exceeded":
    case "rate_limit_error":
      return "请求过于频繁";
    case "TimeoutError":
    case "ETIMEDOUT":
    case "UND_ERR_CONNECT_TIMEOUT":
    case "UND_ERR_HEADERS_TIMEOUT":
    case "UND_ERR_BODY_TIMEOUT":
      return "请求超时";
    case "NetworkError":
    case "ECONNRESET":
    case "ECONNREFUSED":
    case "ENOTFOUND":
    case "EAI_AGAIN":
    case "EPIPE":
    case "UND_ERR_SOCKET":
      return "网络中断";
    case "AbortError":
      return "请求中止";
  }
}

function diagnostic(error: unknown) {
  let category, status;
  // LibreChat 可能在外层只给出通用错误，模型的失败原因在 error 或 cause 里。
  for (let depth = 0; depth < 4 && error; depth++) {
    const data = fields(error);
    const current = [
      data.status,
      data.statusCode,
      data.status_code,
      fields(data.response).status,
      data.code,
      error,
    ]
      .map(statusCode)
      .find(Boolean);
    const specific = [data.code, data.type, data.name, error].map(protocolCategory).find(Boolean);
    category = specific ?? statusCategory(current) ?? category;
    status = current ?? status;
    error = data.error ?? data.cause ?? (Array.isArray(data.choices) ? data.choices[0] : undefined);
  }
  return { category, status };
}

function fallback(status?: number) {
  if (status && status >= 500) return "上游服务异常";
  if (status && status >= 400) return "上游拒绝请求";
  return "上游响应异常";
}

export class LibreChatFailure extends Error {
  readonly status?: number;
  readonly upstreamStatus?: number;
  readonly category: string;

  constructor(
    readonly operation: Operation,
    error?: unknown,
    http?: number,
  ) {
    const { status, category } = diagnostic(error);
    const reason =
      category ??
      statusCategory(http) ??
      (error instanceof TypeError ? "网络中断" : fallback(http ?? status));
    const code = http ?? status;
    super("LibreChat" + (code ? " HTTP " + code : "") + " " + reason);
    this.status = code;
    this.upstreamStatus = http && http !== status ? status : undefined;
    this.category = reason;
  }
}

export function failureSummary(error: unknown) {
  if (error instanceof LibreChatFailure) {
    const { operation, category, status, upstreamStatus } = error;
    const http = status ? "，HTTP " + status : "";
    const upstream = upstreamStatus ? "，上游 HTTP " + upstreamStatus : "";
    return "LibreChat " + operation + "，" + category + http + upstream;
  }
  const { category, status } = diagnostic(error);
  return (category ?? "内部错误") + (status ? "，HTTP " + status : "");
}

// 失败后最多再等一秒。响应过大、损坏或读取中断时，仍保留已收到的 HTTP 状态。
async function errorBody(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) return;
  const cancel = () => void reader.cancel().catch(() => undefined);
  const timeout = setTimeout(cancel, ERROR_WAIT_MS);
  try {
    const bytes = new Uint8Array(MAX_ERROR_BYTES);
    let size = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (size + chunk.value.length > bytes.length) return;
      bytes.set(chunk.value, size);
      size += chunk.value.length;
    }
    return JSON.parse(new TextDecoder().decode(bytes.subarray(0, size)));
  } catch {
    return undefined;
  } finally {
    clearTimeout(timeout);
    cancel();
  }
}

export async function failedResponse(operation: Operation, response: Response) {
  return new LibreChatFailure(operation, await errorBody(response), response.status);
}
