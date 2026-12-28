import { DiscoveryFeed, type DiscoveryQuery, type TeamSearch } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { planDiscovery } from "../layout";
import type { JournalReaction } from "../journal";
import { readFrame, requireOpen, stale, type Frame } from "./access";
import { deliver, react, review, validateRecord } from "./delivery";
import { filterFrame, filterSelected } from "./audience";
import { discovery, forTeam, gather, teamCard, type TeamRef } from "./direction";
import type { DiscoveryOptions } from "./options";
import { planet } from "./planet";
import { askFromCard } from "./question";
import { choose, precompute } from "./ranking";

export type { DiscoveryOptions };
export type DiscoveryService = ReturnType<typeof createDiscovery>;

function feed(frame: Frame, items: DiscoveryFeed["items"], paused = false) {
  return DiscoveryFeed.parse({
    event_id: frame.event.id,
    phase_id: frame.phaseId,
    phase_version: frame.phaseVersion,
    ended: frame.ended,
    paused,
    items,
  });
}

async function layout(options: DiscoveryOptions, frame: Frame) {
  const event_id = frame.event.id;
  const response = await options.sources.activities.cards({ event_id, user_id: frame.actor });
  if (response.event_id !== event_id) throw stale();
  const event = frame.ended ? { ...frame.event, current_phase: "after" } : frame.event;
  return planDiscovery(event, response.items);
}

async function browse(options: DiscoveryOptions, frame: Frame, query: DiscoveryQuery) {
  const plan = await layout(options, frame);
  if (frame.ended) {
    if (query.checked_in || query.unteamed)
      throw new AppError("conflict", "活动已结束，请清除筛选后查看推荐记录");
    const people = await review(options, frame, plan.people);
    return feed(frame, plan.fill(people));
  }
  const pool = await gather(options, await filterFrame(options, frame, query));
  const search = discovery(pool, query);
  const { selected, paused } = await choose(options, pool, search, plan.people);
  const latest = await layout(options, frame);
  const current = await filterSelected(options, frame, query, selected.slice(0, latest.people));
  const people = await deliver(options, frame, search, current);
  return feed(frame, latest.fill(people), paused);
}

async function teammates(options: DiscoveryOptions, frame: Frame, ref: TeamRef, query: TeamSearch) {
  requireOpen(frame);
  const search = forTeam(frame, await teamCard(options, frame, ref), query);
  const pool = await gather(options, await filterFrame(options, frame, query));
  const { selected, paused } = await choose(options, pool, search, 4);
  const current = forTeam(frame, await teamCard(options, frame, ref), query);
  if (current.key !== search.key) throw stale();
  const latest = await filterSelected(options, frame, query, selected);
  const people = await deliver(options, frame, search, latest);
  return feed(
    frame,
    people.map((person) => ({ kind: "person", person })),
    paused,
  );
}

export function createDiscovery(options: DiscoveryOptions) {
  const read = (actor: string, event: string) =>
    readFrame(options.sources, options.clock, actor, event);
  return {
    discover: async (actor: string, event: string, query: DiscoveryQuery) =>
      browse(options, await read(actor, event), query),
    planet: async (actor: string, event: string, review?: string[]) =>
      planet(options, await read(actor, event), review),
    team: async (actor: string, event: string, board: string, id: string, query: TeamSearch) =>
      teammates(options, await read(actor, event), { board, id }, query),
    react: (actor: string, event: string, id: string, reaction: JournalReaction) =>
      react(options, actor, event, id, reaction),
    question: askFromCard.bind(null, options),
    async source(actor: string, event: string, target: string, id: string) {
      try {
        return await validateRecord(options, actor, event, id, target);
      } catch (error) {
        if (
          error instanceof AppError &&
          ["forbidden", "not_found", "conflict"].includes(error.code)
        )
          return false;
        throw error;
      }
    },
    precompute: precompute(options),
  };
}
