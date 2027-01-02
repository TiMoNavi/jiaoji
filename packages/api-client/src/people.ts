import { request } from "./transport";
import type { PersonDetail } from "@jiaoji/schema";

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

export async function sendIntroductionRequest(targetId: string, message: string) {
  const response = await request("/api/contacts/requests", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ target_id: targetId, message }),
  });
  const result = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!response.ok) throw new Error(result.error?.message ?? "发送失败，请稍后重试");
}
