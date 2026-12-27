import type {
  ACTIVITY_INTERNAL,
  CONTACT_EXCHANGE,
  EVENT_INTERNAL,
  IDENTITY_INTERNAL,
  PROFILE_INTERNAL,
  SIGNUP_INTERNAL,
  EventContext,
  InternalApi,
  ProfileCandidate,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { eventEnd, retentionPeriod } from "../needs/access";

export interface DiscoverySources {
  events: Pick<InternalApi<typeof EVENT_INTERNAL>, "context" | "gates">;
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "roster">;
  profiles: Pick<InternalApi<typeof PROFILE_INTERNAL>, "matchEvidence" | "matchPage">;
  contact?: Pick<InternalApi<typeof CONTACT_EXCHANGE>, "incomingSource">;
  identity: Pick<InternalApi<typeof IDENTITY_INTERNAL>, "cards">;
  activities: Pick<InternalApi<typeof ACTIVITY_INTERNAL>, "cards" | "teamContext"> &
    Partial<Pick<InternalApi<typeof ACTIVITY_INTERNAL>, "projects" | "pool">>;
}

export interface Frame {
  actor: string;
  event: EventContext;
  phaseId: string | null;
  phaseVersion: number;
  ended: boolean;
  expired: boolean;
  admissionId: string;
  admissions: Map<string, string>;
  people: Map<string, ProfileCandidate>;
  viewer: ProfileCandidate;
  consented: boolean;
}

export function stale() {
  return new AppError("conflict", "本场情况有变，请刷新后重新找人");
}

export function locked() {
  return new AppError("forbidden", "请先完善并发布我的画像，再回到本场推荐", {
    action: "publish_profile",
    href: "/chat?from=find",
  });
}

export async function participant(sources: DiscoverySources, actor: string, eventId: string) {
  const input = { event_id: eventId };
  const [{ context: event }, { events }, { members }] = await Promise.all([
    sources.events.context(input),
    sources.events.gates({ event_ids: [eventId] }),
    sources.signups.roster(input),
  ]);
  const gate = events.find((info) => info.id === eventId);
  if (!gate || gate.status !== "published" || event?.id !== eventId)
    throw new AppError("not_found", "活动不存在或尚未发布");
  const ends = eventEnd(gate);
  if (Number.isNaN(ends) || event.phase_version === undefined)
    throw new AppError("unavailable", "无法确认当前时段，请稍后重试");
  const admissions = new Map<string, string>();
  for (const item of members) if (item.admission_id) admissions.set(item.id, item.admission_id);
  const admissionId = admissions.get(actor);
  if (!admissionId) throw new AppError("forbidden", "请先加入这场活动");
  return { event, phaseVersion: event.phase_version, admissions, admissionId, ends };
}

async function publishedMembers(
  sources: DiscoverySources,
  actor: string,
  eventId: string,
  admissions: Map<string, string>,
  only?: string[],
) {
  const ids = new Set(
    only ? [actor, ...only.filter((id) => admissions.has(id))] : admissions.keys(),
  );
  const evidence = await sources.profiles.matchEvidence({
    event_id: eventId,
    viewer_id: actor,
    ids: [...ids],
  });
  if (!evidence.viewer_published) throw locked();
  const people = new Map(
    evidence.people.filter((row) => ids.has(row.user_id)).map((row) => [row.user_id, row]),
  );
  const consented = evidence.viewer_consented;
  const own = consented ? people.get(actor) : null;
  const published = evidence.viewer_pub_no ?? own?.pub_no;
  if (
    typeof published !== "number" ||
    !Number.isSafeInteger(published) ||
    published <= 0 ||
    (own && own.pub_no !== published)
  )
    throw stale();
  const viewer = own ?? { user_id: actor, pub_no: published, rank: [], cite: [] };
  people.delete(actor);
  return { people, viewer, consented };
}

export async function readFrame(
  sources: DiscoverySources,
  clock: () => Date,
  actor: string,
  eventId: string,
  only?: string[],
): Promise<Frame> {
  const { event, admissions, admissionId, ends, phaseVersion } = await participant(
    sources,
    actor,
    eventId,
  );
  const { people, viewer, consented } = await publishedMembers(
    sources,
    actor,
    eventId,
    admissions,
    only,
  );
  const now = +clock();
  const phaseId = event.current_phase ?? null;
  return {
    actor,
    event,
    viewer,
    consented,
    admissionId,
    admissions,
    people,
    phaseId,
    phaseVersion,
    ended: now >= ends,
    expired: now >= ends + retentionPeriod,
  };
}

export function consentRevision(profile: ProfileCandidate) {
  return profile.consent_revision;
}

export function assertCurrent(before: Frame, after: Frame) {
  if (
    before.actor !== after.actor ||
    before.event.id !== after.event.id ||
    before.phaseId !== after.phaseId ||
    before.phaseVersion !== after.phaseVersion ||
    before.admissionId !== after.admissionId ||
    before.ended !== after.ended ||
    before.viewer.pub_no !== after.viewer.pub_no ||
    before.consented !== after.consented ||
    consentRevision(before.viewer) !== consentRevision(after.viewer) ||
    before.expired !== after.expired
  )
    throw stale();
}

export function requireOpen(frame: Frame) {
  if (frame.ended) throw new AppError("conflict", "活动已结束，可回顾以前的推荐");
}
