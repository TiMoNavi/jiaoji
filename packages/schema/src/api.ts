/**
 * REST API 的路由前缀与错误格式。决定见 docs/design/10-decisions.md D9。
 *
 * - REST：`/api/...`（不带版本号；前后端同仓同发，破坏性变更走 schema CHANGELOG）
 * - SSE：`/api/conversations/{id}/stream`（GET，支持 Last-Event-ID）和
 *        `/api/conversations/{id}/turns`（POST，响应体即本轮的 SSE 流）
 * - MCP：`/mcp/{namespace}`（Streamable HTTP），namespace ∈ profile | material | ui | event | match
 * - 公开页：`/p/{handle}`、`/e/{code}`、`/e/{event}/p/{handle}`（Next.js，不走 /api）
 *
 * 错误统一为 `{ "error": { code, message, details?, request_id? } }`，HTTP 状态码见 API_ERROR_STATUS。
 * message 面向用户，使用中文；details 面向程序。
 */
import { z } from "zod";

export const API_PREFIX = "/api";
export const MCP_PREFIX = "/mcp";

export const API_ROUTES = {
  health: `${API_PREFIX}/health`,
  draft: (draftId: string) => `${API_PREFIX}/drafts/${encodeURIComponent(draftId)}`,
  conversationTurns: (id: string) => `${API_PREFIX}/conversations/${encodeURIComponent(id)}/turns`,
  conversationStream: (id: string) =>
    `${API_PREFIX}/conversations/${encodeURIComponent(id)}/stream`,
  eventContext: (eventId: string) => `${API_PREFIX}/events/${encodeURIComponent(eventId)}/context`,
  visibleContacts: (ownerId: string) =>
    `${API_PREFIX}/contacts/${encodeURIComponent(ownerId)}/visible`,
  mcp: (namespace: string) => `${MCP_PREFIX}/${namespace}`,
} as const;

export const API_ERROR_STATUS = {
  bad_request: 400,
  validation_failed: 422,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  /** 草稿版本落后：details.current_version 给出最新版本号 */
  version_conflict: 409,
  conflict: 409,
  gone: 410,
  payload_too_large: 413,
  rate_limited: 429,
  /** 同场对同一人已用完撤回后的重发次数，换成留言请求也不能再发。 */
  resend_limit_reached: 429,
  internal: 500,
  upstream_failed: 502,
  unavailable: 503,
} as const;

export type ApiErrorCode = keyof typeof API_ERROR_STATUS;
export const ApiErrorCode = z
  .enum(Object.keys(API_ERROR_STATUS) as [ApiErrorCode, ...ApiErrorCode[]])
  .meta({ id: "ApiErrorCode" });

export const ApiError = z
  .object({
    error: z.object({
      code: ApiErrorCode,
      message: z.string(),
      details: z.unknown().optional(),
      request_id: z.string().optional(),
    }),
  })
  .meta({ id: "ApiError" });
export type ApiError = z.infer<typeof ApiError>;

export function apiError(
  code: ApiErrorCode,
  message: string,
  details?: unknown,
): { status: number; body: ApiError } {
  const body: ApiError = { error: { code, message } };
  if (details !== undefined) body.error.details = details;
  return { status: API_ERROR_STATUS[code], body };
}
