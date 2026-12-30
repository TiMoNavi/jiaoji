import { activityMine, activityPerson, ActivityTeamsArgs, type ActivityView } from "@jiaoji/schema";
import type { AssistantQuery, AssistantReader } from "../../assistant-data";

type View = Extract<ActivityView, { kind: "team" }>;

function teams({ data }: View) {
  return data.teams.filter((item) => !item.hidden);
}

function memberships(view: View, person: string) {
  return teams(view).filter((team) => team.members.some((member) => member.user_id === person));
}

function own(views: View[]) {
  return {
    teams: views.flatMap((view) =>
      teams(view)
        .filter((team) => team.id === view.data.my_team_id)
        .map((team) => ({
          name: team.name,
          recruiting: team.recruiting,
          size: team.members.length,
          max_size: view.config.max_size,
        })),
    ),
    applied_teams: views.flatMap((view) =>
      teams(view)
        .filter((team) => view.data.applied.includes(team.id))
        .map((team) => team.name),
    ),
  };
}

function publicTeams(views: View[], { input, now, limited, matches, people }: AssistantQuery) {
  const { text, joinable_only } = ActivityTeamsArgs.parse(input);
  const all = views
    .flatMap((view) =>
      teams(view).map((team) => {
        const {
          data,
          config: { closes_at, max_size },
        } = view;
        return {
          id: team.id,
          name: team.name,
          recruiting: team.recruiting,
          members: people(team.members),
          max_size,
          closes_at,
          joinable:
            (!closes_at || Date.parse(closes_at) > now.getTime()) &&
            team.recruitment_open !== false &&
            data.my_team_id !== team.id &&
            team.members.length < max_size,
          mine: data.my_team_id === team.id,
          applied: data.applied.includes(team.id),
        };
      }),
    )
    .filter(
      (team) => (!joinable_only || team.joinable) && matches(text, team.name, team.recruiting),
    );
  const { items, note } = limited(all, views.length > 0, "组队");
  const joined = views.some((view) => view.data.my_team_id)
    ? "用户已经在一支队伍里，要加入别的队伍得先退出"
    : undefined;
  return { teams: items, note: [note, joined].filter(Boolean).join("；") || undefined };
}

export default {
  entriesForPerson(view, id) {
    return view.kind === "team" ? memberships(view, id).map((team) => team.id) : [];
  },
  read(request) {
    const views = request.views.filter((view) => view.kind === "team");
    if (request.tool === activityMine.name) return own(views);
    const { personId: id } = request;
    if (request.tool === activityPerson.name && id) {
      return {
        teams: views.flatMap((view) =>
          memberships(view, id).map((team) => ({
            name: team.name,
            recruiting: team.recruiting,
            leader: team.leader_id === id,
            size: team.members.length,
            max_size: view.config.max_size,
          })),
        ),
      };
    }
    return publicTeams(views, request);
  },
} satisfies AssistantReader;
