import type {
  ACTIVITY_INTERNAL,
  ACTIVITY_PUBLICATION,
  CONTACT_EXCHANGE,
  EVENT_INTERNAL,
  IDENTITY_INTERNAL,
  PROFILE_INTERNAL,
  SIGNUP_INTERNAL,
  EventContext,
  InternalApi,
  ProfileCandidate,
} from "@jiaoji/schema";
import { canInEvent } from "@jiaoji/policy";
import { PeopleVisibility } from "@jiaoji/schema";
import { directionKey, type JournalRecord } from "../journal";
import type { DiscoveryOptions } from "./options";
import { AppError } from "@jiaoji/server";
import { eventEnd, retentionPeriod } from "../needs/access";
import { eventProfiles } from "./quotable";

export interface DiscoverySources {
  events: Pick<InternalApi<typeof EVENT_INTERNAL>, "context" | "gates">;
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "roster"> &
    Partial<Pick<InternalApi<typeof SIGNUP_INTERNAL>, "membership">>;
  profiles: Pick<
    InternalApi<typeof PROFILE_INTERNAL>,
    "matchEvidence" | "matchPage" | "publishedUserIds"
  >;
  contact?: Pick<InternalApi<typeof CONTACT_EXCHANGE>, "incomingSource">;
  identity: Pick<InternalApi<typeof IDENTITY_INTERNAL>, "cards">;
  activities: Pick<InternalApi<typeof ACTIVITY_INTERNAL>, "cards" | "teamContext"> &
    InternalApi<typeof ACTIVITY_PUBLICATION> &
    Partial<Pick<InternalApi<typeof ACTIVITY_INTERNAL>, "projects" | "pool">>;
}

export interface Frame {
  actor: string;
  event: EventContext;
  peopleVisibility: string;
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

export function locked(profileEnabled = true) {
  if (!profileEnabled) return new AppError("forbidden", "请先在个人主页发布画像，再回来找人");
  return new AppError("forbidden", "请先完善并发布我的画像，再回到本场推荐", {
    action: "publish_profile",
    href: "/chat?from=find",
  });
}

function closed() {
  return new AppError("forbidden", "这场活动暂未开放找人，请返回活动查看其他功能");
}

function requirePeople(enabled: boolean) {
  if (!enabled) throw closed();
}

async function currentGate(sources: DiscoverySources, eventId: string) {
  const { events } = await sources.events.gates({ event_ids: [eventId] });
  const gate = events.find((item) => item.id === eventId);
  return gate?.status === "published" && gate.entrances?.people !== false ? gate : undefined;
}

export async function peopleOpen(sources: DiscoverySources, eventId: string) {
  return !!(await currentGate(sources, eventId));
}

export async function confirmPeople(sources: DiscoverySources, eventId: string) {
  requirePeople(await peopleOpen(sources, eventId));
}

async function admissionNumbers(sources: DiscoverySources, eventId: string) {
  const { members } = await sources.signups.roster({ event_id: eventId });
  const admissions = new Map<string, string>();
  for (const item of members) if (item.admission_id) admissions.set(item.id, item.admission_id);
  return admissions;
}

// 独立主页申请也要复核双方本次入场，但不依赖找人开关。
export async function confirmAdmissions(
  sources: DiscoverySources,
  frame: Frame,
  targets: readonly string[],
) {
  const admissions = await admissionNumbers(sources, frame.event.id);
  if (admissions.get(frame.actor) !== frame.admissionId) throw stale();
  for (const id of targets) {
    const prior = frame.admissions.get(id);
    if (!prior || prior !== admissions.get(id)) throw stale();
  }
}

// 推荐日志写入或曝光复核后，只比较本次交付的人。其他成员进出不应中断读者的请求。
export async function confirmDelivery(
  sources: DiscoverySources,
  frame: Frame,
  targets: readonly string[],
) {
  const [gate] = await Promise.all([
    currentGate(sources, frame.event.id),
    confirmAdmissions(sources, frame, targets),
  ]);
  if (!gate) throw closed();
  return gate;
}

export async function participant(sources: DiscoverySources, actor: string, eventId: string) {
  const input = { event_id: eventId };
  const [{ context: event }, { events }, admissions] = await Promise.all([
    sources.events.context(input),
    sources.events.gates({ event_ids: [eventId] }),
    admissionNumbers(sources, eventId),
  ]);
  const gate = events.find((info) => info.id === eventId);
  if (!gate || gate.status !== "published" || event?.id !== eventId)
    throw new AppError("not_found", "活动不存在或尚未发布");
  const ends = eventEnd(gate);
  if (Number.isNaN(ends) || event.phase_version === undefined)
    throw new AppError("unavailable", "无法确认当前时段，请稍后重试");
  const admissionId = admissions.get(actor);
  if (!admissionId) throw new AppError("forbidden", "请先加入这场活动");
  const peopleVisibility = gate.people_visibility;
  return {
    event,
    phaseVersion: event.phase_version,
    admissions,
    admissionId,
    ends,
    peopleEnabled: gate.entrances?.people !== false,
    profileEnabled: gate.entrances?.profile !== false,
    peopleVisibility,
  };
}

async function publishedMembers(
  sources: DiscoverySources,
  actor: string,
  eventId: string,
  admissions: Map<string, string>,
  profileEnabled: boolean,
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
  if (!evidence.viewer_published) throw locked(profileEnabled);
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

export function readFrame(
  sources: DiscoverySources,
  clock: () => Date,
  actor: string,
  eventId: string,
  only?: string[],
) {
  return memberFrame(sources, clock, actor, eventId, "matching", only);
}

// 主页申请和收件箱只读取指定的一对成员。来信授权由详情流程另行复核，不能给发现或对话复用。
export function contactFrame(
  sources: DiscoverySources,
  clock: () => Date,
  actor: string,
  eventId: string,
  target: string,
) {
  return memberFrame(sources, clock, actor, eventId, "contact", [target]);
}

async function memberFrame(
  sources: DiscoverySources,
  clock: () => Date,
  actor: string,
  eventId: string,
  purpose: "matching" | "contact",
  only?: string[],
): Promise<Frame> {
  const seat = await participant(sources, actor, eventId);
  if (purpose === "matching") requirePeople(seat.peopleEnabled);
  const { event, admissions, admissionId, ends, phaseVersion, peopleVisibility } = seat;
  const { people, viewer, consented } = await publishedMembers(
    sources,
    actor,
    eventId,
    admissions,
    seat.profileEnabled,
    only,
  );
  if (purpose === "matching") await confirmPeople(sources, eventId);
  const now = +clock();
  const phaseId = event.current_phase ?? null;
  return {
    actor,
    event,
    ...eventProfiles(event, viewer, people),
    consented,
    admissionId,
    admissions,
    phaseId,
    phaseVersion,
    peopleVisibility,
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

type Phase = Pick<Frame, "phaseId" | "phaseVersion">;
export function planetKey({ phaseId, phaseVersion }: Phase) {
  return directionKey("planet", phaseId, phaseVersion);
}

export function isPlanetRecord(row: JournalRecord) {
  return row.surface === "discover" && row.directionKey === planetKey(row);
}

async function rosterVisible(options: DiscoveryOptions, frame: Frame) {
  const scope = PeopleVisibility.safeParse(frame.peopleVisibility);
  if (!scope.success) throw new AppError("unavailable", "暂时无法确认名单范围，请稍后再试");
  // roster 只包含已入场成员。仅主办方可见时，还要复核本人在本场的管理职责。
  if (scope.data !== "organizer") return true;
  const { signups } = options.sources;
  if (!signups.membership) throw stale();
  const event_id = frame.event.id;
  const { member } = await signups.membership({ event_id, user_id: frame.actor });
  if (member?.event_id !== event_id || member.state !== "active") throw stale();
  return canInEvent(member, "manage");
}

// 名单和管理职责可能在读账号、曝光记录或写入推荐日志时改变。
export async function currentRoster(
  options: DiscoveryOptions,
  frame: Frame,
  targets?: readonly string[],
) {
  const gate = targets
    ? await confirmDelivery(options.sources, frame, targets)
    : await currentGate(options.sources, frame.event.id);
  if (!gate) throw closed();
  return rosterVisible(options, { ...frame, peopleVisibility: gate.people_visibility });
}

async function stillRecommended(options: DiscoveryOptions, frame: Frame, ids: string[]) {
  if (!ids.length) return new Set<string>();
  if (!options.reviewExposure)
    throw new AppError("unavailable", "暂时无法确认推荐设置，请稍后重试");
  const skip = (key: string) => options.journal.excluded(frame.actor, frame.event.id, key);
  const general = directionKey("discover", frame.phaseId, frame.phaseVersion, null, null);
  const [allowed, skipped, hidden] = await Promise.all([
    options.reviewExposure(ids, +options.clock()),
    skip(general),
    skip(planetKey(frame)),
  ]);
  return new Set(ids.filter((id) => allowed.has(id) && !skipped.has(id) && !hidden.has(id)));
}

export async function planetRoster(options: DiscoveryOptions, frame: Frame, review?: string[]) {
  const initial = await rosterVisible(options, frame);
  const targets = initial ? (review ?? [...frame.people.keys()]) : [];
  const [{ cards }, allowed] = await Promise.all([
    options.sources.identity.cards({ ids: [frame.actor, ...targets] }),
    review ? stillRecommended(options, frame, targets) : undefined,
  ]);
  const visible = initial && (await currentRoster(options, frame));
  const active = new Set(cards.filter((row) => row.status === "active").map((row) => row.id));
  if (!active.has(frame.actor)) throw new AppError("forbidden", "请重新登录后进入活动");
  const people = new Map(
    [...frame.people].filter(([id]) => visible && active.has(id) && (!allowed || allowed.has(id))),
  );
  return { ...frame, people, visible };
}

export async function allowedHistory(
  options: DiscoveryOptions,
  frame: Frame,
  rows: JournalRecord[],
) {
  const ids = rows.filter(isPlanetRecord).map((row) => row.targetId);
  if (!ids.length) return rows;
  const roster = await planetRoster(options, frame, ids);
  return rows.filter((row) => !isPlanetRecord(row) || roster.people.has(row.targetId));
}

export function requireOpen(frame: Frame) {
  if (frame.ended) throw new AppError("conflict", "活动已结束，可回顾以前的推荐");
}
