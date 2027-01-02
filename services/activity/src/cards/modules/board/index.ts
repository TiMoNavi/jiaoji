import type {
  ActivityHomeModule,
  ActivityView,
  ActivityProjectCard,
  EntryView,
} from "@jiaoji/schema";
import type { BoardState } from "../../../board";
import type { CardInput, CardSnapshot } from "../../snapshot";
import { publicText, sourceVersion } from "../../source";
import { base, availability } from "../../progress";
import { isUpcoming } from "../../../opening";

type Contribution = BoardState["entries"][string] & { admissions?: Record<string, string> };

function currentAuthor(entry: Contribution, admissions: ReadonlyMap<string, string>) {
  const original = entry.admissions?.[entry.owner];
  return (
    entry.members.includes(entry.owner) && (!original || original === admissions.get(entry.owner))
  );
}

function authors(state: unknown, admissions: ReadonlyMap<string, string>) {
  return Object.values((state as BoardState).entries)
    .filter((entry) => currentAuthor(entry, admissions))
    .map((entry) => entry.owner);
}

function placements({ snapshot, view }: CardInput, id: string) {
  const found: ActivityProjectCard["placements"] = [];
  for (const contest of snapshot.views.values()) {
    if (
      !("published_at" in contest.data) ||
      !("results" in contest.data) ||
      contest.links.entries !== view.id ||
      !contest.data.published_at
    )
      continue;
    const result = contest.data.results?.find((row) => row.entry_id === id);
    if (result)
      found.push({ contest_id: contest.id, track: publicText(result.track), rank: result.rank });
  }
  return found;
}

function author({ row, snapshot }: CardInput, entry: EntryView) {
  const source = (row.state as BoardState).entries[entry.id];
  if (!source || !currentAuthor(source, snapshot.members.admissions)) return null;
  const owner = source.owner;
  if (!owner || snapshot.ended || owner === snapshot.actor.userId || !snapshot.published.has(owner))
    return null;
  if (!["members", "public"].includes(snapshot.event.people_visibility)) return null;
  // 展示时用于顶替已离场者的第一位队员不是作者，不能据此发起介绍。
  return snapshot.members.admissions.has(owner) ? owner : null;
}

export function projectCards(input: CardInput): ActivityProjectCard[] {
  const { view, snapshot } = input;
  if (view.kind !== "board" || isUpcoming(view.config, snapshot.now)) return [];
  return view.data.entries.map((entry) => {
    const fields = {
      kind: "project" as const,
      activity_id: view.id,
      target_id: entry.id,
      title: publicText(entry.title),
      summary: publicText(entry.summary),
      team_name: entry.team_id ? publicText(entry.by) : null,
      author_id: author(input, entry),
      placements: placements(input, entry.id),
      gaps: snapshot.ended ? [] : entry.gaps.map(publicText),
    };
    return { ...fields, actions: ["view"], source_version: sourceVersion(input, fields) };
  });
}

export function progressOf(view: ActivityView, snapshot: CardSnapshot): ActivityHomeModule {
  if (view.kind !== "board") throw new Error("入口与板块类型不一致");
  const source = view.links.teams ? snapshot.views.get(view.links.teams)?.data : undefined;
  const member =
    source &&
    "teams" in source &&
    "my_team_id" in source &&
    source.teams.some((item) => !item.hidden && item.id === source.my_team_id);
  const blocked = Boolean(view.links.teams) && !view.data.allow_solo && !member;
  const submitted = view.data.entries.some(
    (entry) =>
      entry.mine || entry.members.some((person) => person.user_id === snapshot.actor.userId),
  );
  const { status, allowed, opens_at } = availability(view, snapshot, {
    completed: submitted,
    blocked,
  });
  return {
    ...base(view, status, allowed ? ["view", "submit"] : ["view"]),
    kind: view.kind,
    opens_at,
    submitted,
    by_team: view.links.teams && !source ? undefined : view.data.by_team,
    ...(source ? { team_activity_id: view.links.teams } : {}),
    closes_at: view.config.closes_at,
  };
}

export default { progress: progressOf, authors };
