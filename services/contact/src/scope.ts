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
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "roster">;
  events: Pick<InternalApi<typeof EVENT_INTERNAL>, "gates">;
  clock?: () => Date;
}

export interface ExchangeServices extends Directory {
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

async function members(directory: Directory, gates: EventGate[]) {
  const rooms = new Map<string, Map<string, Seat>>();
  // 全场只读一次。限制同时在途的场次数，避免一次积压检查挤满报名服务。
  for (let offset = 0; offset < gates.length; offset += 8) {
    await Promise.all(
      gates.slice(offset, offset + 8).map(async ({ id }) => {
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
  const [cards, gates] = await Promise.all([
    accounts(directory, ids),
    events.length ? directory.events.gates({ event_ids: events }) : { events: [] },
  ]);
  const published = gates.events.filter(
    (gate) => gate.status === "published" && events.includes(gate.id),
  );
  const rosters = await members(directory, published);
  const deadlines = new Map(published.map((gate) => [gate.id, deadline(gate)]));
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

/** 同意介绍后双方都可反馈；活动结束只停止新介绍，满 30 天停止反馈。 */
export function feedbackOpen(scope: Access, eventId: string | null) {
  const end = eventId && scope.deadlines.get(eventId);
  return typeof end === "number" && now(scope.directory).getTime() < end + 30 * 24 * 60 * 60 * 1000;
}

export function requireOpen(scope: Access, eventId: string | null) {
  if (!running(scope, eventId))
    throw new AppError("conflict", "活动已结束或未开放，请返回活动查看详情");
}

export function bind(scope: Access, pair: EventPair & { eventId: string }) {
  const room = scope.rosters.get(pair.eventId);
  if (!scope.cards.has(pair.targetId) || !scope.cards.has(pair.requesterId)) {
    throw new AppError("not_found", "找不到这位成员");
  }
  if (!room?.has(pair.requesterId) || !room.has(pair.targetId)) {
    throw new AppError("forbidden", "双方都需入场后才能发送介绍请求");
  }
  requireOpen(scope, pair.eventId);
  const requesterAdmissionId = room.get(pair.requesterId)?.admission_id;
  const targetAdmissionId = room.get(pair.targetId)?.admission_id;
  const at = now(scope.directory);
  if (
    !requesterAdmissionId ||
    !targetAdmissionId ||
    !unchanged(room.get(pair.requesterId), requesterAdmissionId, at) ||
    !unchanged(room.get(pair.targetId), targetAdmissionId, at)
  ) {
    throw new AppError("conflict", "暂时无法核对入场记录，请刷新后再试");
  }
  return { requesterAdmissionId, targetAdmissionId };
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
  const { events } = await services.events.gates({ event_ids: shared });
  const open = events.filter(
    (event) =>
      shared.includes(event.id) &&
      event.status === "published" &&
      now(services).getTime() < deadline(event),
  );
  if (!open.length) throw new AppError("conflict", "没有仍在进行的共同活动");
  if (open.length !== 1) throw new AppError("validation_failed", "请选择要发送介绍的活动");
  return open[0]!.id;
}
