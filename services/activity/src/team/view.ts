import type { Person, TeamData, TeamView } from "@jiaoji/schema";
import { active, ended, teamOf, type Context, type Team } from "./state";
import { namesForPoster } from "./credits";

const canReview = (team: Team, actor: Context["actor"]) =>
  team.leader === actor.userId || actor.role === "organizer";

function teamCard(
  id: string,
  team: Team,
  context: Context,
  person: (id: string) => Person,
): TeamView {
  const { actor, config } = context;
  const mine = team.applications?.[actor.userId];
  const remaining = Math.max(0, config.max_size - team.members.length);
  const recruiting = !team.hidden && context.open && !ended(context) && remaining > 0;
  const details = recruiting || team.members.includes(actor.userId) || actor.role === "organizer";
  return {
    id,
    ...(team.hidden ? { hidden: true } : {}),
    name: team.hidden ? "已撤下队伍" : team.name,
    ...(!team.hidden && context.open && { idea: team.idea, progress: team.progress }),
    poster_members:
      team.hidden || !context.open
        ? []
        : namesForPoster(context, team, team.members.map(person), recruiting),
    recruiting: !team.hidden && details ? team.recruiting : "",
    gaps: !team.hidden && details ? (team.gaps ?? []) : [],
    remaining: team.hidden ? 0 : remaining,
    recruitment_open: recruiting,
    leader_id: team.leader,
    members: team.members.map(person),
    ...(!team.hidden && mine ? { my_application: { id: mine.id, status: mine.status } } : {}),
    ...(!team.hidden && canReview(team, actor)
      ? {
          applicants: Object.entries(team.applicants).map(([userId, note]) => ({
            ...person(userId),
            note,
            ...(team.leader === actor.userId && team.applications?.[userId]
              ? { application_id: team.applications[userId].id }
              : {}),
          })),
        }
      : {}),
  };
}

export async function teamView(context: Context): Promise<TeamData> {
  const { actor, state, members, names, admissions } = context;
  const all = active(state, await members(), admissions);
  const teams = Object.fromEntries(
    Object.entries(all.teams).filter(
      ([, team]) => !team.hidden || team.members.includes(actor.userId),
    ),
  );
  const ids = Object.values(teams).flatMap((team) =>
    canReview(team, actor) ? [...team.members, ...Object.keys(team.applicants)] : team.members,
  );
  const cards = await names([...new Set(ids)]);
  const person = (id: string) => ({ user_id: id, display_name: cards.get(id) ?? "已注销" });
  return {
    teams: Object.entries(teams).map(([id, team]) => teamCard(id, team, context, person)),
    my_team_id: teamOf({ teams }, actor.userId),
    applied: Object.entries(teams)
      .filter(([, team]) => Object.hasOwn(team.applicants, actor.userId))
      .map(([id]) => id),
  };
}
