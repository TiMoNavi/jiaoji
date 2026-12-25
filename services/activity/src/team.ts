/**
 * 组队：建队、写招募要求、申请、队长同意、退出。一个板块里每人最多在一支队伍。
 * 同意和拒绝只能由人在界面上点；主办方能移出成员和解散队伍。
 */
import { TeamConfig, Uuid, type EventRole, type TeamData } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { ActivityModule, ModuleContext } from "./framework";
import { assertBefore, rejectContacts } from "./text";

interface Team {
  name: string;
  recruiting: string;
  leader: string;
  members: string[];
  applicants: Record<string, string>;
}

interface State {
  teams: Record<string, Team>;
}

/** 去掉一个人：队长走了由下一位接任，没人了就解散 */
function without(team: Team, userId: string): Team | null {
  const members = team.members.filter((id) => id !== userId);
  if (!members.length) return null;
  const { [userId]: _removed, ...applicants } = team.applicants;
  const leader = team.leader === userId ? members[0]! : team.leader;
  return { ...team, leader, members, applicants };
}

/** 只留还在本场的人：退出活动或被移出的不再占队里的位置 */
function active(state: State, present: Map<string, EventRole>): State {
  const teams: State["teams"] = {};
  for (const [id, team] of Object.entries(state.teams)) {
    let next: Team | null = team;
    for (const userId of team.members) {
      if (next && !present.has(userId)) next = without(next, userId);
    }
    if (!next) continue;
    const applicants = Object.fromEntries(
      Object.entries(next.applicants).filter(([userId]) => present.has(userId)),
    );
    teams[id] = { ...next, applicants };
  }
  return { teams };
}

type Context = ModuleContext<TeamConfig, State>;

const teamOf = (state: State, userId: string) =>
  Object.entries(state.teams).find(([, team]) => team.members.includes(userId))?.[0] ?? null;

function get(state: State, id: string) {
  const team = Object.hasOwn(state.teams, id) ? state.teams[id] : undefined;
  if (!team) throw new AppError("not_found", "这支队伍已经不在了");
  return team;
}

function put(state: State, id: string, team: Team | null): State {
  const teams = { ...state.teams };
  if (team) teams[id] = team;
  else delete teams[id];
  return { teams };
}

/** 加入某队后，撤掉他在别处的申请 */
function withdrawAll(state: State, userId: string): State {
  const teams = Object.fromEntries(
    Object.entries(state.teams).map(([id, team]) => {
      const { [userId]: _removed, ...applicants } = team.applicants;
      return [id, { ...team, applicants }];
    }),
  );
  return { teams };
}

/** 动作的公共部分：先清掉不在场的人，成员还要在截止前 */
async function current({ state, members, config, now, actor }: Context) {
  if (actor.role !== "organizer") assertBefore(config.closes_at, now, "组队");
  return active(state, await members());
}

function assertLeader(team: Team, actor: Context["actor"], organizerToo = false) {
  if (team.leader === actor.userId || (organizerToo && actor.role === "organizer")) return;
  throw new AppError("forbidden", "只有队长能做这个操作");
}

const name = z.string().trim().min(1).max(30);
const recruiting = z.string().trim().max(200);
const create = z.object({ name, recruiting });
const update = z.object({ team_id: Uuid, name, recruiting });
const apply = z.object({ team_id: Uuid, note: z.string().trim().max(100) });
const byTeam = z.object({ team_id: Uuid });
const byPerson = z.object({ team_id: Uuid, user_id: Uuid });
const everyone: EventRole[] = ["organizer", "member"];

export const team: ActivityModule<TeamConfig, State> = {
  kind: "team",
  version: 1,
  title: "组队",
  provides: ["teams"],
  needs: {},
  config: TeamConfig,
  defaultConfig: () => ({ max_size: 5, closes_at: null }),
  initialState: () => ({ teams: {} }),
  actions: {
    create: {
      input: create,
      roles: everyone,
      async apply(context, input: z.infer<typeof create>) {
        const state = await current(context);
        const { userId } = context.actor;
        rejectContacts(input.name, input.recruiting);
        if (teamOf(state, userId)) throw new AppError("conflict", "你已经在一支队伍里了");
        const created = { ...input, leader: userId, members: [userId], applicants: {} };
        return put(withdrawAll(state, userId), randomUUID(), created);
      },
    },
    update: {
      input: update,
      roles: everyone,
      async apply(context, { team_id, ...fields }: z.infer<typeof update>) {
        const state = await current(context);
        const target = get(state, team_id);
        assertLeader(target, context.actor);
        rejectContacts(fields.name, fields.recruiting);
        return put(state, team_id, { ...target, ...fields });
      },
    },
    apply: {
      input: apply,
      roles: everyone,
      async apply(context, { team_id, note }: z.infer<typeof apply>) {
        const state = await current(context);
        const target = get(state, team_id);
        const { userId } = context.actor;
        rejectContacts(note);
        if (teamOf(state, userId)) throw new AppError("conflict", "你已经在一支队伍里了");
        if (target.members.length >= context.config.max_size) {
          throw new AppError("conflict", "这支队伍已经满了");
        }
        const applicants = { ...target.applicants, [userId]: note };
        return put(state, team_id, { ...target, applicants });
      },
    },
    withdraw: {
      input: byTeam,
      roles: everyone,
      async apply(context, { team_id }: z.infer<typeof byTeam>) {
        const state = await current(context);
        const target = get(state, team_id);
        const { [context.actor.userId]: _removed, ...applicants } = target.applicants;
        return put(state, team_id, { ...target, applicants });
      },
    },
    accept: {
      input: byPerson,
      roles: everyone,
      async apply(context, { team_id, user_id }: z.infer<typeof byPerson>) {
        const state = await current(context);
        const target = get(state, team_id);
        assertLeader(target, context.actor);
        if (!Object.hasOwn(target.applicants, user_id) || teamOf(state, user_id)) {
          throw new AppError("conflict", "这条申请已经失效了");
        }
        if (target.members.length >= context.config.max_size) {
          throw new AppError("conflict", "队伍已经满了");
        }
        const cleared = withdrawAll(state, user_id);
        const joined = get(cleared, team_id);
        return put(cleared, team_id, { ...joined, members: [...joined.members, user_id] });
      },
    },
    reject: {
      input: byPerson,
      roles: everyone,
      async apply(context, { team_id, user_id }: z.infer<typeof byPerson>) {
        const state = await current(context);
        const target = get(state, team_id);
        assertLeader(target, context.actor);
        const { [user_id]: _removed, ...applicants } = target.applicants;
        return put(state, team_id, { ...target, applicants });
      },
    },
    leave: {
      input: byTeam,
      roles: everyone,
      async apply(context, { team_id }: z.infer<typeof byTeam>) {
        const state = await current(context);
        const target = get(state, team_id);
        if (!target.members.includes(context.actor.userId)) return context.state;
        return put(state, team_id, without(target, context.actor.userId));
      },
    },
    remove: {
      input: byPerson,
      roles: everyone,
      async apply(context, { team_id, user_id }: z.infer<typeof byPerson>) {
        const state = await current(context);
        const target = get(state, team_id);
        assertLeader(target, context.actor, true);
        if (!target.members.includes(user_id)) return context.state;
        return put(state, team_id, without(target, user_id));
      },
    },
    disband: {
      input: byTeam,
      roles: everyone,
      async apply(context, { team_id }: z.infer<typeof byTeam>) {
        const state = await current(context);
        assertLeader(get(state, team_id), context.actor, true);
        return put(state, team_id, null);
      },
    },
  },
  async report({ state, members }) {
    const present = await members();
    const teams = Object.values(active(state, present).teams);
    const grouped = new Set(teams.flatMap((item) => item.members));
    const alone = [...present].filter(([id, role]) => role === "member" && !grouped.has(id));
    return {
      metrics: [
        { label: "队伍", value: String(teams.length) },
        { label: "还没组队", value: String(alone.length) },
      ],
    };
  },
  async view({ state, actor, members, names }): Promise<TeamData> {
    const { teams } = active(state, await members());
    const ids = Object.values(teams).flatMap((t) => [...t.members, ...Object.keys(t.applicants)]);
    const cards = await names([...new Set(ids)]);
    const person = (userId: string) => ({
      user_id: userId,
      display_name: cards.get(userId) ?? "已注销",
    });
    return {
      teams: Object.entries(teams).map(([id, t]) => ({
        id,
        name: t.name,
        recruiting: t.recruiting,
        leader_id: t.leader,
        members: t.members.map(person),
        ...(t.leader === actor.userId || actor.role === "organizer"
          ? {
              applicants: Object.entries(t.applicants).map(([userId, note]) => ({
                ...person(userId),
                note,
              })),
            }
          : {}),
      })),
      my_team_id: teamOf({ teams }, actor.userId),
      applied: Object.entries(teams)
        .filter(([, t]) => Object.hasOwn(t.applicants, actor.userId))
        .map(([id]) => id),
    };
  },
  provide: {
    async teams({ state, members }) {
      return Object.entries(active(state, await members()).teams).map(([id, t]) => ({
        id,
        name: t.name,
        leader: t.leader,
        members: t.members,
      }));
    },
  },
  forget(state, userId) {
    let next = state;
    for (const [id, target] of Object.entries(state.teams)) {
      if (target.members.includes(userId)) next = put(next, id, without(target, userId));
    }
    return withdrawAll(next, userId);
  },
};
