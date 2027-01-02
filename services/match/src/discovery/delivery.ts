import type { DiscoveryPerson, ProfileCandidate } from "@jiaoji/schema";
import { recheckPair, type PairSnapshot } from "../evidence";
import { authorized } from "../evidence/authorization";
import { pagesFor, personView } from "./person";
import type { JournalEntry, JournalRecord } from "../journal";
import {
  allowedHistory,
  assertCurrent,
  consentRevision,
  readFrame,
  stale,
  type Frame,
} from "./access";
import { gather, pair, previous, type Pool, type Search } from "./direction";
import type { DiscoveryOptions } from "./options";
import type { Ranked } from "./ranking";

function current(profile: ProfileCandidate, before: PairSnapshot["viewer"]) {
  return (
    profile.user_id === before.user_id &&
    profile.pub_no === before.pub_no &&
    consentRevision(profile) === before.consent_revision
  );
}

export function stillVisible(frame: Frame, row: JournalRecord) {
  const person = frame.people.get(row.targetId);
  return (
    !frame.expired &&
    frame.actor === row.viewerId &&
    frame.event.id === row.eventId &&
    frame.admissionId === row.viewerAdmissionId &&
    frame.admissions.get(row.targetId) === row.targetAdmissionId &&
    person &&
    current(frame.viewer, row.snapshot.viewer) &&
    current(person, row.snapshot.candidate) &&
    authorized(person).quotable.length > 0
  );
}

export function currentEvidence(pool: Pool, row: JournalRecord, search?: Search) {
  const { frame } = pool;
  if (
    !search ||
    search.surface !== row.surface ||
    search.key !== row.directionKey ||
    !stillVisible(frame, row) ||
    frame.ended ||
    row.phaseVersion !== frame.phaseVersion ||
    row.phaseId !== frame.phaseId
  )
    return null;
  return recheckPair(pair(pool, search, row.targetId), row.snapshot);
}

export async function recommendationDetail(
  options: DiscoveryOptions,
  actor: string,
  eventId: string,
  id: string,
  target?: string,
) {
  const row = await options.journal.read(actor, eventId, id);
  if (
    !row ||
    row.recommendationId !== id.toLowerCase() ||
    (target !== undefined && target !== row.targetId)
  )
    return null;
  const frame = await readFrame(options.sources, options.clock, actor, eventId, [row.targetId]);
  if (!stillVisible(frame, row) || frame.ended) return null;
  const pool = await gather(options, frame, row.surface);
  const card = currentEvidence(pool, row, await previous(options, pool, row));
  return card && { recommendation_id: row.recommendationId, reason: card.reason };
}

export async function validateRecord(
  options: DiscoveryOptions,
  actor: string,
  eventId: string,
  id: string,
  target?: string,
) {
  return Boolean(await recommendationDetail(options, actor, eventId, id, target));
}

export function entry(frame: Frame, search: Search, item: Ranked): JournalEntry {
  return {
    viewerId: frame.actor,
    eventId: frame.event.id,
    targetId: item.userId,
    viewerAdmissionId: frame.admissionId,
    targetAdmissionId: frame.admissions.get(item.userId)!,
    phaseId: frame.phaseId,
    phaseVersion: frame.phaseVersion,
    surface: search.surface,
    directionKey: search.key,
    sessionId: search.sessionId,
    teamBoardId: search.team?.board,
    teamId: search.team?.id,
    snapshot: item.snapshot,
  };
}

export async function again(options: DiscoveryOptions, before: Frame, ids: string[]) {
  const frame = await readFrame(options.sources, options.clock, before.actor, before.event.id, ids);
  assertCurrent(before, frame);
  return frame;
}

export async function deliver(
  options: DiscoveryOptions,
  before: Frame,
  search: Search,
  selected: Ranked[],
  checkFrame?: (current: Frame) => Promise<Frame>,
) {
  const ids = selected.map((item) => item.userId);
  if (!ids.length) return [];
  const pages = await pagesFor(options, before, ids);
  const latest = await again(options, before, ids);
  const frame = checkFrame ? await checkFrame(latest) : latest;
  const pool: Pool = search.planet
    ? { frame, needs: new Map() }
    : await gather(options, frame, search.surface);
  const eligible = selected.flatMap((item) => {
    const id = item.userId;
    const needs = search.surface === "dialogue" ? [] : pool.needs.get(id)?.memberTexts;
    const view = personView(before, frame, id, pages.get(id), needs);
    if (!view) return [];
    const card = recheckPair(pair(pool, search, id), item.snapshot);
    if (!card) return [];
    const person = { ...view, kind: card.kind, reason: card.reason };
    return [{ record: entry(frame, search, item), person }];
  });
  if (!eligible.length) return [];
  const saved = await options.journal.save(eligible.map((item) => item.record));
  return eligible.map(({ person }, i): DiscoveryPerson => ({
    ...person,
    recommendation_id: saved[i]!.recommendationId,
  }));
}

export const reviewReason = "你在这场活动里看过这位成员。";

export async function review(options: DiscoveryOptions, frame: Frame, limit: number) {
  if (frame.expired || !limit) return [];
  const recent = await options.journal.recent(frame.actor, frame.event.id, frame.admissionId);
  const valid = recent.filter((row) => stillVisible(frame, row));
  const rows = (await allowedHistory(options, frame, valid)).slice(0, limit);
  const ids = rows.map((row) => row.targetId);
  const pages = await pagesFor(options, frame, ids);
  const fresh = await again(options, frame, ids);
  return (await allowedHistory(options, fresh, rows)).flatMap((row): DiscoveryPerson[] => {
    const view = personView(frame, fresh, row.targetId, pages.get(row.targetId));
    if (!view || !stillVisible(fresh, row)) return [];
    return [
      {
        ...view,
        kind: "review",
        reason: reviewReason,
        recommendation_id: row.recommendationId,
      },
    ];
  });
}

export async function react(
  options: DiscoveryOptions,
  actor: string,
  eventId: string,
  id: string,
  reaction: NonNullable<JournalRecord["reaction"]>,
) {
  if (!(await validateRecord(options, actor, eventId, id))) throw stale();
  if (!(await options.journal.react(actor, eventId, id, reaction))) throw stale();
  return { reaction };
}
