import { api, ApiFailure, fetchPersonDetail } from "@jiaoji/api-client";
import { Uuid, type PersonDetail } from "@jiaoji/schema";

/** 原卡已有推荐号时只读这次推荐。不允许失败后自动改用同一对话里较新的理由。 */
export async function conversationDetail(
  id: string,
  eventId: string,
  conversationId: string,
  recommendationId: string | undefined,
  signal: AbortSignal,
) {
  const invalid = new ApiFailure("forbidden", "找人记录已变化，请回到本场重新查看");
  if (![id, eventId, conversationId].every((value) => Uuid.safeParse(value).success)) throw invalid;
  if (recommendationId !== undefined && !Uuid.safeParse(recommendationId).success) throw invalid;
  const detail = recommendationId
    ? await api<PersonDetail>(
        `/match/people/${id}?event_id=${eventId}&recommendation_id=${recommendationId}`,
        "GET",
        undefined,
        signal,
      )
    : await fetchPersonDetail(id, conversationId, { cache: "no-store", signal });
  signal.throwIfAborted();
  if (detail?.brief?.id !== id) throw invalid;
  if (
    recommendationId &&
    detail.brief.recommendation_id &&
    detail.brief.recommendation_id !== recommendationId
  )
    throw invalid;
  return detail;
}
