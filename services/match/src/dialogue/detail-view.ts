import { matchPersonCard, type PersonDetail } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { DiscoveryOptions } from "../discovery";
import type { Frame } from "../discovery/access";
import { visiblePublication } from "../discovery/person";
import { eventNeed } from "../discovery/quotable";
import { judgePair } from "../evidence";
import { authorized } from "../evidence/authorization";
import { invitationLine } from "../evidence/reason";
import { MatchError } from "../service/results";
import { approvedDetail } from "../service/brief-view";
import { matchContext } from "../types";

function unavailable(): never {
  throw new MatchError("本次介绍已失效，请回到活动重新查看");
}

// 收件方不读发件人的推荐日志、搜索条件和私密意向。按收件人自己当前可见的证据重新判断。
export async function incomingReason(
  policy: DiscoveryOptions,
  frame: Frame,
  id: string,
  grantId: string,
) {
  const check = policy.sources.contact?.incomingSource;
  const profile = frame.people.get(id);
  if (!check || !profile || frame.expired) unavailable();
  const eventId = frame.event.id;
  const input = { event_id: eventId, user_id: frame.actor, grant_id: grantId.toLowerCase() };
  const proof = await check(input).catch(() => {
    throw new AppError("unavailable", "暂时无法核对来信，请稍后重试");
  });
  if (proof.sender_id !== id) unavailable();
  const { quotable } = authorized(profile);
  if (!quotable.length) unavailable();
  const needs = frame.ended
    ? undefined
    : await policy.needs.evidence(frame.actor, eventId, [frame.actor, id]);
  const { card } = judgePair({
    eventId,
    viewer: { profile: frame.viewer, needs: eventNeed(frame.event, needs?.get(frame.actor)) },
    candidate: { profile, needs: eventNeed(frame.event, needs?.get(id)) },
  });
  if (card && card.kind !== "member") return { reason: card.reason };
  return { reason: invitationLine(quotable) };
}

export async function detailView(
  policy: DiscoveryOptions,
  frame: Frame,
  id: string,
  detail: PersonDetail,
): Promise<PersonDetail> {
  const current = approvedDetail(detail, frame.people.get(id), matchContext(frame.event));
  if (!detail.page) return current;
  const page = visiblePublication(frame, id, detail.page);
  if (!page) unavailable();
  const active = frame.ended
    ? undefined
    : await policy.needs.member?.(frame.actor, frame.event.id, id);
  const card = matchPersonCard(page, active?.items.map((row) => row.text) ?? []);
  const brief = { ...current.brief, name: page.owner.displayName };
  return { ...current, brief, page, card };
}
