/** 浏览器里调用活动接口。同源请求，登录状态走 Cookie。 */
import { request } from "./transport";
import type { ApiErrorCode } from "@jiaoji/schema";

export class ApiFailure extends Error {
  constructor(
    readonly code: ApiErrorCode | "network",
    message: string,
    readonly registrationRequired = false,
    readonly phaseImpact?: { current_phase: string; affected_count: number },
  ) {
    super(message);
  }
}

function phaseImpact(status: number, problem: { code?: unknown; details?: unknown } | null) {
  if (status !== 409 || problem?.code !== "conflict") return;
  const details = problem.details;
  if (!details || typeof details !== "object") return;
  if (!("current_phase" in details && "affected_count" in details)) return;
  const { current_phase, affected_count } = details;
  if (typeof current_phase !== "string" || !/^[a-z][a-z0-9_-]{0,30}$/.test(current_phase)) return;
  if (
    typeof affected_count !== "number" ||
    !Number.isSafeInteger(affected_count) ||
    affected_count < 0
  )
    return;
  return { current_phase, affected_count };
}

function requestBody(body: unknown, inviteCode?: string): RequestInit {
  const headers = inviteCode ? { "X-Invite-Code": inviteCode } : undefined;
  if (body === undefined) return headers ? { headers } : {};
  if (body instanceof Blob) return { body, ...(headers ? { headers } : {}) };
  return {
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
  inviteCode?: string,
): Promise<T> {
  let response: Response;
  try {
    response = await request(`/api${path}`, {
      method,
      signal,
      cache: "no-store",
      ...requestBody(body, inviteCode),
    });
  } catch {
    if (signal?.aborted) throw new ApiFailure("network", "请求超时，请稍后重试");
    throw new ApiFailure("network", "网络连接失败，请稍后再试");
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiFailure(
      data?.error?.code ?? "internal",
      data?.error?.message ?? "服务暂时不可用，请稍后再试",
      data?.error?.details?.registration_required === true,
      phaseImpact(response.status, data?.error),
    );
  }
  return data as T;
}

export function loginUrl(returnTo: string) {
  return `/login?return_to=${encodeURIComponent(returnTo)}`;
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : "出错了，请稍后再试";
}
