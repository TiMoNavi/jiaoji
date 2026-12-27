import type {
  ActivityTeamCard,
  ActivityTeamRequest,
  TeamView,
  ActivityProjectCard,
  EntryView,
  ActivityTaskCard,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { BoardState } from "../board";
import type { CardInput, CardSnapshot } from "./snapshot";
import { publicText, endedAt, sourceVersion } from "./source";
import { isUpcoming } from "../opening";

function recruitment(
  input: CardInput,
  team: TeamView,
  actions: ActivityTeamCard["actions"],
): ActivityTeamCard {
  const fields = {
    kind: "team" as const,
    activity_id: input.row.id,
    target_id: team.id,
    title: publicText(team.name),
    recruiting: publicText(team.recruiting),
    remaining: team.remaining,
    gaps: team.gaps.map(publicText),
    actions,
  };
  return { ...fields, source_version: sourceVersion(input, fields) };
}

export function teamCards(input: CardInput): ActivityTeamCard[] {
  const { snapshot, view } = input;
  if (view.kind !== "team" || view.data.my_team_id || endedAt(view.config.closes_at, snapshot))
    return [];
  return view.data.teams.flatMap((team) => {
    if (team.hidden || !team.recruitment_open || !team.remaining) return [];
    const applied = view.data.applied.includes(team.id);
    return [recruitment(input, team, ["view", applied ? "withdraw" : "apply"])];
  });
}

const missing = () => new AppError("not_found", "没有这支队伍，请返回活动查看");
const unavailable = () => new AppError("conflict", "招募已变化或停止，请返回队伍查看");

/** 主页和真正找人都只认当前入场后仍在的本人队伍。招募开关已经按本板块截止时间核对。 */
export function canFindTeammates(
  team: TeamView | undefined,
  mine: string | null,
  snapshot: CardSnapshot,
) {
  return Boolean(
    team &&
    team.id === mine &&
    !team.hidden &&
    team.recruitment_open &&
    team.gaps.length > 0 &&
    team.remaining > 0 &&
    !snapshot.ended,
  );
}

export function currentTeam(snapshot: CardSnapshot, request: ActivityTeamRequest) {
  const row = snapshot.rows.find((item) => item.id === request.activity_id.toLowerCase());
  if (!row || row.kind !== "team") throw missing();
  const view = snapshot.views.get(row.id);
  if (!view || view.kind !== "team") throw unavailable();
  const team = view.data.teams.find((item) => item.id === request.team_id.toLowerCase());
  if (!team || team.hidden) throw missing();
  if (view.data.my_team_id !== team.id) throw new AppError("forbidden", "请从本人所在的队伍找人");
  if (!canFindTeammates(team, view.data.my_team_id, snapshot)) throw unavailable();
  const card = recruitment({ snapshot, row, view }, team, ["view"]);
  if (request.source_version && request.source_version !== card.source_version) throw unavailable();
  return card;
}

function placements({ snapshot, view }: CardInput, id: string) {
  const found: ActivityProjectCard["placements"] = [];
  for (const contest of snapshot.views.values()) {
    if (
      contest.kind !== "contest" ||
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
  const owner = (row.state as BoardState).entries[entry.id]?.owner;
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

export const taskAction = { self: "complete", code: "enter_code", organizer: "ask_staff" } as const;

export function taskCards(input: CardInput): ActivityTaskCard[] {
  const { snapshot, view } = input;
  if (
    view.kind !== "tasks" ||
    isUpcoming(view.config, snapshot.now) ||
    !snapshot.actor.participant ||
    endedAt(view.config.closes_at, snapshot)
  )
    return [];
  return view.config.tasks
    .filter((task) => !view.data.done[task.id])
    .map((task) => {
      const fields = {
        kind: "task" as const,
        activity_id: view.id,
        target_id: task.id,
        title: publicText(task.title),
        description: publicText(task.description),
        verify: task.verify,
      };
      return {
        ...fields,
        actions: [taskAction[task.verify]],
        source_version: sourceVersion(input, fields),
      };
    });
}
