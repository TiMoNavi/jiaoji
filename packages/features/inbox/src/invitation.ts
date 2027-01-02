import { api, ApiFailure, type fetchPersonDetail } from "@jiaoji/api-client";
import { contactCardText, openingTopics } from "@jiaoji/web-kit/contacts";
import { validId } from "./route";
import type { Row } from "./rows";

type Detail = Awaited<ReturnType<typeof fetchPersonDetail>>;

export function invitationSource({ id, item, state }: Row) {
  if (!validId(id) || id !== item?.id || !validId(item.event_id) || item.status !== "pending")
    return;
  const incoming = state === "pending";
  if (!incoming && state !== "sent") return;
  const peer = incoming ? item.requesterId : item.targetId;
  if (!validId(peer)) return;
  const query = new URLSearchParams({ event_id: item.event_id });
  // 对方的推荐号只代表对方的权限。看收到的请求必须按本人和来信重新取卡片。
  if (incoming) query.set("grant_id", id);
  else if (item.recommendation_id != null) {
    if (!validId(item.recommendation_id)) return;
    query.set("recommendation_id", item.recommendation_id);
  }
  return {
    peer,
    incoming,
    recommendation: query.get("recommendation_id"),
    path: "/match/people/" + peer + "?" + query,
  };
}

function lines(items?: string[]) {
  return Array.isArray(items) ? items.map(contactCardText).filter(Boolean).slice(0, 3) : [];
}

// 同场详情还含完整说明书。收件箱只保留已裁剪卡片的字段，不用原文事实补缺。
export async function readInvitation(
  source: NonNullable<ReturnType<typeof invitationSource>>,
  signal: AbortSignal,
) {
  const detail = await api<Detail>(
    source.path,
    "GET",
    undefined,
    AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  );
  signal.throwIfAborted();
  const brief = detail?.brief;
  if (brief?.id !== source.peer || (brief.recommendation_id ?? null) !== source.recommendation)
    throw new ApiFailure("forbidden", "来信对象或推荐已变化");
  const card = detail.card;
  const work = lines(card?.work);
  return {
    tagline: contactCardText(card?.tagline),
    identity: lines(card?.identity),
    work,
    offers: lines(card?.offers),
    needs: lines(card?.needs),
    reason: contactCardText(brief.reason),
    topics: !source.incoming && card ? openingTopics({ ...detail, card: { ...card, work } }) : [],
  };
}

export type Invitation = Awaited<ReturnType<typeof readInvitation>>;
