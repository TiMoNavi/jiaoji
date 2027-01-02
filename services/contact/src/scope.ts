import type {
  EVENT_INTERNAL,
  IDENTITY_INTERNAL,
  InternalApi,
  MATCH_INTERNAL,
  SIGNUP_INTERNAL,
  EventGate,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { contactGrants } from "./db";

export interface Directory {
  identity: Pick<InternalApi<typeof IDENTITY_INTERNAL>, "cards">;
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "roster"> &
    Partial<Pick<InternalApi<typeof SIGNUP_INTERNAL>, "memberships">>;
  events: Pick<InternalApi<typeof EVENT_INTERNAL>, "gates">;
  clock?: () => Date;
  pendingLimit?: number;
}

export interface ExchangeServices extends Directory {
  dailyRequestLimit?: number;
  withdrawResendLimit?: number;
  signups: Directory["signups"] & Pick<InternalApi<typeof SIGNUP_INTERNAL>, "memberships">;
  match?: Pick<InternalApi<typeof MATCH_INTERNAL>, "recommendationSource">;
}

type EventPair = Pick<typeof contactGrants.$inferSelect, "requesterId" | "targetId" | "eventId">;
type BoundGrant = EventPair &
  Pick<
    typeof contactGrants.$inferSelect,
    "requesterAdmissionId" | "targetAdmissionId" | "createdAt" | "revokedAt"
  >;
interface Seat {
  admission_id?: string;
  joined_at?: string | null;
}

export const now = (directory: Directory) => directory.clock?.() ?? new Date();

function deadline(event: EventGate) {
  return event.ends_at === null ? Infinity : Date.parse(event.ends_at);
}

export const introductionRetention = 30 * 24 * 60 * 60 * 1_000;
export const gatePageSize = 100;

/** 活动服务有歧义、未发布或日期无效时，不展示也不删除该场的明细。 */
export async function publishedEnds(events: Directory["events"], ids: string[]) {
  const ends = new Map<string, number>();
  for (let offset = 0; offset < ids.length; offset += gatePageSize) {
    const page = ids.slice(offset, offset + gatePageSize);
    const result = await events.gates({ event_ids: page });
    const seen = new Set<string>();
    for (const gate of result.events) {
      const id = gate.id.toLowerCase();
      if (!page.includes(id)) continue;
      const end = deadline(gate);
      if (seen.has(id) || gate.status !== "published" || Number.isNaN(end)) ends.delete(id);
      else ends.set(id, end);
      seen.add(id);
    }
  }
  return ends;
}

async function members(directory: Directory, eventIds: string[]) {
  const rooms = new Map<string, Map<string, Seat>>();
  // 全场只读一次。限制同时在途的场次数，避免一次积压检查挤满报名服务。
  for (let offset = 0; offset < eventIds.length; offset += 8) {
    await Promise.all(
      eventIds.slice(offset, offset + 8).map(async (id) => {
        const { members } = await directory.signups.roster({ event_id: id });
        rooms.set(id, new Map(members.map((member) => [member.id, member])));
      }),
    );
  }
  return rooms;
}

async function accounts(directory: Directory, ids: string[]) {
  type Card = Awaited<ReturnType<Directory["identity"]["cards"]>>["cards"][number];
  const active = new Map<string, Card>();
  for (let offset = 0; offset < ids.length; offset += 500) {
    const { cards } = await directory.identity.cards({ ids: ids.slice(offset, offset + 500) });
    for (const card of cards) if (card.status === "active") active.set(card.id, card);
  }
  return active;
}

export async function access(directory: Directory, pairs: EventPair[]) {
  const ids = [...new Set(pairs.flatMap(({ requesterId, targetId }) => [requesterId, targetId]))];
  const events = [...new Set(pairs.flatMap(({ eventId }) => eventId ?? []))];
  const [cards, deadlines] = await Promise.all([
    accounts(directory, ids),
    publishedEnds(directory.events, events),
  ]);
  const retained = events.filter((id) => detailsOpen(directory, deadlines.get(id)));
  const rosters = await members(directory, retained);
  return { cards, rosters, deadlines, directory };
}

export type Access = Awaited<ReturnType<typeof access>>;

function unchanged(seat: Seat | undefined, admissionId: string | null, created: Date) {
  if (!seat) return false;
  if (admissionId) {
    if (seat.admission_id !== admissionId) return false;
    if (seat.joined_at === undefined) return true;
  }
  // 旧申请无入场编号。只有名册能证明当时已在场，才允许继续处理。
  return Boolean(seat.joined_at && Date.parse(seat.joined_at) <= created.getTime());
}

export function inScope(scope: Access, grant: BoundGrant) {
  if (!grant.eventId || grant.revokedAt) return false;
  if (!detailsOpen(scope.directory, scope.deadlines.get(grant.eventId))) return false;
  if (!scope.cards.has(grant.requesterId) || !scope.cards.has(grant.targetId)) return false;
  const room = scope.rosters.get(grant.eventId);
  return (
    unchanged(room?.get(grant.requesterId), grant.requesterAdmissionId, grant.createdAt) &&
    unchanged(room?.get(grant.targetId), grant.targetAdmissionId, grant.createdAt)
  );
}

export function running(scope: Access, eventId: string | null) {
  if (!eventId) return false;
  const endsAt = scope.deadlines.get(eventId);
  return endsAt !== undefined && now(scope.directory).getTime() < endsAt;
}

type RequestGrant = BoundGrant & Pick<typeof contactGrants.$inferSelect, "via" | "status">;

/** 首页、收件箱和推荐积压使用同一个可处理条件。 */
export function actionable(scope: Access, grant: RequestGrant) {
  return (
    grant.status === "pending" &&
    grant.via === "request" &&
    inScope(scope, grant) &&
    running(scope, grant.eventId)
  );
}

/** 结束时停止新介绍，30 天后统一关闭旧介绍、通知和反馈来源。 */
function detailsOpen(directory: Directory, end?: number) {
  return end !== undefined && now(directory).getTime() < end + introductionRetention;
}

export function requireOpen(scope: Access, eventId: string | null) {
  if (!running(scope, eventId))
    throw new AppError("conflict", "活动已结束或未开放，请返回活动查看详情");
}

export function admissions(scope: Access, pair: EventPair & { eventId: string }) {
  const room = scope.rosters.get(pair.eventId);
  const requester = room?.get(pair.requesterId);
  const target = room?.get(pair.targetId);
  const requesterAdmissionId = requester?.admission_id;
  const targetAdmissionId = target?.admission_id;
  const at = now(scope.directory);
  if (
    !requesterAdmissionId ||
    !targetAdmissionId ||
    !unchanged(requester, requesterAdmissionId, at) ||
    !unchanged(target, targetAdmissionId, at)
  )
    return;
  return { requesterAdmissionId, targetAdmissionId };
}

export function bind(scope: Access, pair: EventPair & { eventId: string }) {
  const room = scope.rosters.get(pair.eventId);
  if (!scope.cards.has(pair.targetId) || !scope.cards.has(pair.requesterId)) {
    throw new AppError("not_found", "找不到这位成员");
  }
  requireOpen(scope, pair.eventId);
  if (!room?.has(pair.requesterId) || !room.has(pair.targetId)) {
    throw new AppError("forbidden", "双方都需入场后才能发送介绍请求");
  }
  const current = admissions(scope, pair);
  if (!current) {
    throw new AppError("conflict", "暂时无法核对入场记录，请刷新后再试");
  }
  return current;
}

/** 旧入口没带场次时，仅有一个仍开放的共同活动才可推定。 */
export async function onlySharedEvent(
  services: ExchangeServices,
  requesterId: string,
  targetId: string,
) {
  const active = async (user_id: string) => {
    const { items } = await services.signups.memberships({ user_id });
    return new Set(items.filter((row) => row.state === "active").map((row) => row.event_id));
  };
  const [mine, theirs] = await Promise.all([active(requesterId), active(targetId)]);
  const shared = [...mine].filter((id) => theirs.has(id));
  if (!shared.length) throw new AppError("forbidden", "只有同场活动成员可以发送介绍请求");
  if (shared.length === 1) return shared[0]!;
  const ends = await publishedEnds(services.events, shared);
  const open = [...ends].filter(([, end]) => now(services).getTime() < end);
  if (!open.length) throw new AppError("conflict", "没有仍在进行的共同活动");
  if (open.length !== 1) throw new AppError("validation_failed", "请选择要发送介绍的活动");
  return open[0]![0];
}
