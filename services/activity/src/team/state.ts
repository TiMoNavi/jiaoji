import type { EventRole, TeamApplication, TeamConfig } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { randomUUID } from "node:crypto";
import type { ModuleContext } from "../framework";

export interface Team {
  hidden?: boolean;
  name: string;
  idea?: string;
  progress?: string;
  posterAdmissions?: Record<string, string>;
  membership?: Record<string, string>;
  recruiting: string;
  gaps?: string[];
  leader: string;
  members: string[];
  applicants: Record<string, string>;
  admissions?: Record<string, string>;
  /** 每人只留最近一条。撤回时用 null 记住曾申请过，防止旧审批误处理下一次申请。 */
  applications?: Record<string, (TeamApplication & { repeated?: boolean }) | null>;
}

export interface State {
  teams: Record<string, Team>;
}

export type Context = ModuleContext<TeamConfig, State>;

export const teamOf = (state: State, userId: string) =>
  Object.entries(state.teams).find(([, team]) => team.members.includes(userId))?.[0] ?? null;

export function get(state: State, id: string, leavingUser?: string) {
  const team = Object.hasOwn(state.teams, id) ? state.teams[id] : undefined;
  if (!team || (team.hidden && (!leavingUser || !team.members.includes(leavingUser))))
    throw new AppError("not_found", "这支队伍已经不在了");
  return team;
}

export function put(state: State, id: string, team: Team | null): State {
  const teams = { ...state.teams };
  if (team) teams[id] = team;
  else delete teams[id];
  return { teams };
}

/** 队长离开时由仍在场的下一位接任，无人时解散。 */
function retain(team: Team, keep: (userId: string) => boolean): Team | null {
  const members = team.members.filter(keep);
  if (!members.length) return null;
  const leader = members.includes(team.leader) ? team.leader : members[0]!;
  const applicants = Object.fromEntries(
    Object.entries(team.applicants).filter(([userId]) => keep(userId)),
  );
  const admissions = Object.fromEntries(
    Object.entries(team.admissions ?? {}).filter(([userId]) => keep(userId)),
  );
  const applications = Object.fromEntries(
    Object.entries(team.applications ?? {}).filter(([userId]) => keep(userId)),
  );
  const posterAdmissions = Object.fromEntries(
    Object.entries(team.posterAdmissions ?? {}).filter(([id]) => members.includes(id)),
  );
  const membership = Object.fromEntries(
    Object.entries(team.membership ?? {}).filter(([id]) => members.includes(id)),
  );
  return {
    ...team,
    leader,
    members,
    applicants,
    admissions,
    applications,
    posterAdmissions,
    membership,
  };
}

export function without(team: Team, userId: string) {
  return retain(team, (id) => id !== userId);
}

/** 旧记录没有入场标识，仅核对名单。新记录在离场后重新加入时不恢复旧职责和申请。 */
export function active(
  state: State,
  present: ReadonlyMap<string, EventRole>,
  admissions: Context["admissions"],
): State {
  const teams: State["teams"] = {};
  for (const [id, team] of Object.entries(state.teams)) {
    const current = retain(team, (userId) => {
      const previous = team.admissions?.[userId];
      return present.has(userId) && (!previous || previous === admissions.get(userId));
    });
    if (current) teams[id] = current;
  }
  return { teams };
}

export function remember(team: Team, userId: string, context: Context): Team {
  const admission = context.admissions.get(userId);
  if (!admission) return team;
  const membership = { ...team.membership };
  if (team.members.includes(userId)) membership[userId] ??= randomUUID();
  return { ...team, membership, admissions: { ...team.admissions, [userId]: admission } };
}

/** 加入某队后，撤掉他在别处的申请。 */
export function withdrawAll(state: State, userId: string): State {
  const teams = { ...state.teams };
  for (const [id, team] of Object.entries(teams)) {
    if (Object.hasOwn(team.applicants, userId)) teams[id] = cancel(team, userId);
  }
  return { teams };
}

export function cancel(team: Team, userId: string) {
  const { [userId]: _removed, ...applicants } = team.applicants;
  const applications = { ...team.applications, [userId]: null };
  return { ...team, applicants, applications };
}

export function ended({ config, now }: Context) {
  return config.closes_at !== null && Date.parse(config.closes_at) <= now.getTime();
}

export function leavingHidden(state: State, userId: string, teamId?: string) {
  if (!teamId || !Object.hasOwn(state.teams, teamId)) return false;
  const team = state.teams[teamId];
  return Boolean(team?.hidden && team.members.includes(userId));
}

export async function current(context: Context) {
  const present = await context.members();
  if (!present.has(context.actor.userId)) throw new AppError("not_found", "活动不存在");
  return active(context.state, present, context.admissions);
}
