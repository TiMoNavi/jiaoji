import type { ActivityTeamCard, DiscoveryQuery, TeamSearch } from "@jiaoji/schema";
import type { NeedEvidence, PairInput } from "../evidence";
import { directionKey, type JournalRecord, type JournalSurface } from "../journal";
import { authorized, needsVisible, safeText } from "../evidence/authorization";
import { eventNeed } from "./quotable";
import { projectsOf, type ProjectFact } from "../member-data";
import { matchContext } from "../types";
import { modelFact } from "../verify";
import { isPlanetRecord, planetKey, planetRoster, stale, type Frame } from "./access";
import { publishedForCards } from "./publications";
import type { DiscoveryOptions } from "./options";

export interface TeamRef {
  board: string;
  id: string;
}
export interface Search {
  surface: JournalSurface;
  key: string;
  team?: TeamRef;
  sessionId?: string;
  planet?: true;
  intent?: string;
  need?: string;
}

export interface Pool {
  frame: Frame;
  needs: Map<string, NeedEvidence>;
  projects?: Map<string, ProjectFact[]>;
}

export async function dialogueProjects(options: DiscoveryOptions, frame: Frame) {
  const read = options.sources.activities.projects;
  const visible = new Map<string, ProjectFact[]>();
  if (!read || !frame.people.size) return visible;
  const context = matchContext(frame.event);
  for (const [id, items] of await projectsOf(read, frame.event.id)) {
    const profile = frame.people.get(id);
    if (!profile || !authorized(profile).quotable.length) continue;
    const approved = items.flatMap((item) => {
      const allowed = modelFact(item, context);
      return allowed ? [{ ...item, text: allowed.text }] : [];
    });
    if (approved.length) visible.set(id, approved);
  }
  return visible;
}

export async function gather(
  options: DiscoveryOptions,
  frame: Frame,
  surface?: JournalSurface,
): Promise<Pool> {
  const ids = [frame.actor, ...frame.people.keys()];
  const needs = await options.needs.evidence(frame.actor, frame.event.id, ids);
  const projects = surface === "dialogue" ? await dialogueProjects(options, frame) : undefined;
  return { frame, needs, projects };
}

export function discovery(pool: Pool, { direction }: DiscoveryQuery): Search {
  const { frame, needs } = pool;
  const need = needs.get(frame.actor)?.rank.find((row) => row.id === direction);
  if (direction && direction !== "interest" && !need) throw stale();
  const key = directionKey(
    "discover",
    frame.phaseId,
    frame.phaseVersion,
    direction ?? null,
    need?.version ?? null,
  );
  return { surface: "discover", key, need: direction };
}

/** 星球按名单与曝光轮换，同场成员不需要先与本人产生交集。 */
export function forPlanet(frame: Frame): Search {
  return { surface: "discover", planet: true, key: planetKey(frame) };
}

export async function teamCard(options: DiscoveryOptions, frame: Frame, ref: TeamRef) {
  const published = await publishedForCards(options.sources, frame, "team");
  const { event_id, team } = await options.sources.activities.teamContext({
    published,
    event_id: frame.event.id,
    user_id: frame.actor,
    activity_id: ref.board,
    team_id: ref.id,
  });
  if (
    event_id !== frame.event.id ||
    team.activity_id !== ref.board ||
    team.target_id !== ref.id ||
    !team.remaining ||
    !team.gaps.length
  )
    throw stale();
  return team;
}

export function forTeam(frame: Frame, card: ActivityTeamCard, query: TeamSearch): Search {
  const { gap } = query;
  const intent = gap === undefined ? card.gaps.join("、") : card.gaps[gap];
  if (!intent || !safeText(intent)) throw stale();
  const team = { board: card.activity_id, id: card.target_id };
  const key = directionKey(
    "team",
    frame.phaseId,
    frame.phaseVersion,
    team.board,
    team.id,
    card.source_version,
    gap ?? null,
  );
  return { surface: "team", team, key, intent };
}

export function forDialogue(frame: Frame, sessionId: string, intent?: string): Search {
  return {
    surface: "dialogue",
    sessionId,
    intent,
    key: directionKey("dialogue", frame.phaseId, frame.phaseVersion, intent ?? null),
  };
}

function selected(needs: NeedEvidence | undefined, direction?: string) {
  if (!direction) return needs;
  if (direction === "interest") return;
  const rank = needs?.rank.filter((row) => row.id === direction);
  if (!rank?.length) throw stale();
  if (!needsVisible(needs)) return { rank, cite: [], hasPrivate: true };
  const cite = needs!.cite.filter((row) => row.id === direction);
  return { rank, cite, hasPrivate: false };
}

function candidate(pool: Pool, search: Search, id: string) {
  const profile = pool.frame.people.get(id) ?? null;
  const projects = search.surface === "dialogue" && pool.projects?.get(id);
  if (!profile || !projects) return profile;
  return {
    ...profile,
    rank: [...profile.rank, ...projects],
    cite: [...profile.cite, ...projects],
  };
}

export function pair(pool: Pool, search: Search, id: string): PairInput {
  const { frame } = pool;
  const needs = search.planet ? undefined : pool.needs;
  return {
    eventId: frame.event.id,
    surface: search.surface,
    viewer: {
      profile: frame.viewer,
      needs: selected(eventNeed(frame.event, needs?.get(frame.actor)), search.need),
    },
    candidate: {
      profile: candidate(pool, search, id),
      needs: eventNeed(frame.event, needs?.get(id)),
    },
    intent: search.intent,
  };
}

async function priorChoices(options: DiscoveryOptions, pool: Pool, row: JournalRecord) {
  const { frame } = pool;
  if (row.surface === "team" && row.teamBoardId && row.teamId) {
    const card = await teamCard(options, frame, { board: row.teamBoardId, id: row.teamId });
    return [forTeam(frame, card, {}), ...card.gaps.map((_, gap) => forTeam(frame, card, { gap }))];
  }
  if (row.surface === "dialogue" && row.sessionId) {
    const intent = await options.loadIntent?.(row.viewerId, row.sessionId, row.recommendationId);
    return [forDialogue(frame, row.sessionId, intent)];
  }
  const ids = pool.needs.get(frame.actor)?.rank.map((need) => need.id) ?? [];
  return [undefined, "interest", ...ids].map((direction) => discovery(pool, { direction }));
}

export async function previous(options: DiscoveryOptions, pool: Pool, row: JournalRecord) {
  if (isPlanetRecord(row)) {
    const current = await planetRoster(options, pool.frame, [row.targetId]);
    if (!current.people.has(row.targetId)) return;
    return forPlanet(current);
  }
  const choices = await priorChoices(options, pool, row);
  return choices.find((search) => search.key === row.directionKey);
}
