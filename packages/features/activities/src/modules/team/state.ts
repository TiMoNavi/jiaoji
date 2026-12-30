import type { TeamView } from "@jiaoji/schema";
import type { Team } from "../../activity-types";
import { stageOf } from "../../activity-state";
export function myTeam(activity?: Team) {
  return activity?.data.teams.find((team) => team.id === activity.data.my_team_id);
}
export function teammateLink(eventId: string, activity: Team, team: TeamView, ended: boolean) {
  if (
    stageOf(activity, ended) !== "active" ||
    team.id !== activity.data.my_team_id ||
    team.hidden ||
    !team.recruitment_open ||
    team.remaining <= 0 ||
    !team.gaps.length
  )
    return null;
  const query = new URLSearchParams({
    event: eventId,
    via: "team",
    activity: activity.id,
    team: team.id,
  });
  return "/discover?" + query;
}
