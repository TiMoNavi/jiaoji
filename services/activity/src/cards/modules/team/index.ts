import type {
  ActivityHomeModule,
  ActivityHomeAction,
  ActivityView,
  ActivityTeamCard,
  ActivityTeamRequest,
  TeamView,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { CardInput, CardSnapshot } from "../../snapshot";
import { publicText, endedAt, sourceVersion } from "../../source";
import { base } from "../../progress";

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
    snapshot.event.entrances?.people !== false &&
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

export function progressOf(view: ActivityView, snapshot: CardSnapshot): ActivityHomeModule {
  if (view.kind !== "team") throw new Error("入口与板块类型不一致");
  const mine = view.data.teams.find((item) => item.id === view.data.my_team_id);
  const closed = endedAt(view.config.closes_at, snapshot);
  const actions: ActivityHomeAction[] = ["view"];
  if (mine && (mine.hidden || !closed)) actions.push("leave");
  if (!mine && !closed) {
    actions.push("create");
    if (
      view.data.teams.some((item) => item.recruitment_open && !view.data.applied.includes(item.id))
    )
      actions.push("apply");
  }
  const status = mine ? "completed" : closed ? "readonly" : "available";
  return {
    ...base(view, status, actions),
    kind: view.kind,
    joined: Boolean(mine),
    can_find_teammates: canFindTeammates(mine, view.data.my_team_id, snapshot),
    applied: view.data.applied.length,
    closes_at: view.config.closes_at,
    remaining: mine?.remaining ?? 0,
  };
}

export default { progress: progressOf, currentTeam };
