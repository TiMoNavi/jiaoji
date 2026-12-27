import { request } from "./transport";
import { Uuid, type PersonDetail, type ApiErrorCode } from "@jiaoji/schema";
import { api, ApiFailure } from "./api";

/**
 * 点开简卡时取详情：直接走 REST（apps/api 的 GET /api/match/people/:id），不经过模型。
 * conversationId 用来带上这次对话里的逐条对照。
 */
export async function fetchPersonDetail(
  id: string,
  conversationId?: string,
  init: RequestInit = {},
): Promise<PersonDetail> {
  const query = conversationId ? `?conversation=${encodeURIComponent(conversationId)}` : "";
  const response = await request(`/api/match/people/${encodeURIComponent(id)}${query}`, {
    credentials: "include",
    ...init,
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(body.error?.message ?? "暂时打不开这个人的详情");
  }
  return (await response.json()) as PersonDetail;
}

type Introduction = { event_id: string; recommendation_id?: string; request_id: string };
type Receipt = {
  id: string;
  status: "pending" | "sent" | "accepted" | "incoming";
  already_sent: boolean;
};

async function receipt(response: Response): Promise<Receipt> {
  const result = (await response.json().catch(() => null)) as Receipt & {
    error?: { code?: ApiErrorCode; message?: string };
  };
  if (!response.ok)
    throw new ApiFailure(
      result?.error?.code ?? (response.status === 409 ? "conflict" : "internal"),
      result?.error?.message ?? "发送失败，请返回收件箱核对",
    );
  if (
    !Uuid.safeParse(result?.id).success ||
    !["pending", "sent", "accepted", "incoming"].includes(result.status) ||
    (result.status === "incoming" && !result.already_sent) ||
    typeof result.already_sent !== "boolean"
  )
    throw new ApiFailure("network", "还不能确认是否发出，请在收件箱核对");
  return { id: result.id, status: result.status, already_sent: result.already_sent };
}

export async function sendIntroductionRequest(
  targetId: string,
  message = "",
  options?: Introduction,
  signal?: AbortSignal,
) {
  const source = options && {
    event_id: options.event_id,
    recommendation_id: options.recommendation_id,
    request_id: options.request_id,
  };
  const response = await request("/api/contacts/requests", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ target_id: targetId, message, ...source }),
    ...(signal || options ? { signal: signal ?? AbortSignal.timeout(15_000) } : {}),
  }).catch(() => {
    throw new ApiFailure("network", "还不能确认是否发出，请在收件箱核对");
  });
  return receipt(response);
}

type Decision = "accepted" | "ignored";
export type IntroductionChange =
  { action: "withdraw" } | { action: "defer" } | { action: "append"; message: string };

async function patchRequest<T extends Decision | "pending" | "revoked">(
  id: string,
  body: IntroductionChange | { decision: Decision },
  expected: T,
  signal?: AbortSignal,
) {
  if (!Uuid.safeParse(id).success) throw new ApiFailure("bad_request", "请重新打开这条请求");
  const timeout = AbortSignal.timeout(15_000);
  const result = await api<{ id: string; status: T }>(
    "/contacts/requests/" + id,
    "PATCH",
    body,
    signal ? AbortSignal.any([signal, timeout]) : timeout,
  );
  if (result?.id !== id || result.status !== expected)
    throw new ApiFailure("network", "还不能确认处理结果，请刷新收件箱核对");
  return { id, status: result.status };
}

export function decideIntroductionRequest(id: string, decision: Decision, signal?: AbortSignal) {
  return patchRequest(id, { decision }, decision, signal);
}

export async function changeIntroductionRequest(
  id: string,
  change: IntroductionChange,
  signal?: AbortSignal,
) {
  if (change.action === "withdraw")
    return patchRequest(id, { action: "withdraw" }, "revoked", signal);
  if (change.action === "defer") return patchRequest(id, { action: "defer" }, "pending", signal);
  const message = change.message.trim();
  if (!message || message.length > 500)
    throw new ApiFailure("validation_failed", "请补充 1 到 500 字留言");
  return patchRequest(id, { action: "append", message }, "pending", signal);
}
